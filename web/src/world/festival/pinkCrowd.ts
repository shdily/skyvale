import * as THREE from 'three';
import { shops } from './pinkRules';
import { dressTraveller, type AdventurerRig } from '../nodes/art/travellerMesh';
import bind from '../nodes/art/travellers.bind.json';
import type { TravellerId } from '../rpg/travellers';
import { Craft, marketPaint, type Point } from '../render/marketCraft';
import { figurePaint } from '../render/painterly/figure';
import type { StreetActor } from '../render/streetCrowd';
import { equip, familiarShape, limbSlot, pivots, StreetFigure } from '../render/streetFigures';
import type { Trade } from '../render/streetSchedule';

type Dress = (rig: AdventurerRig, paint: THREE.MeshLambertMaterial) => void;

function finish<T>(work:Generator<void,T>):T {
  for (;;) {
    const step=work.next();
    if (step.done) return step.value;
  }
}

interface VertexBatch {
  v:THREE.Vector3;
  n:THREE.Matrix3;
  bounds:THREE.Box3;
  position:Float32Array;
  normal:Int8Array;
  joints:Uint8Array;
  weights:Uint8Array;
}

// Keep the two hot loops outside the generator. A yield between limbs
// is cheap, whereas suspending inside the transform loop is expensive.
function writePoints(part:THREE.Mesh,base:number,batch:VertexBatch) {
  const {v,n,bounds,position,normal,joints,weights}=batch;
  const a=part.geometry.attributes,size=a.position.count;
  const joint=limbSlot(part);
  const xyz=a.position.array, normals=a.normal.array;
  const e=part.matrixWorld.elements,r=n.getNormalMatrix(part.matrixWorld).elements;
  for (let i=0;i<size;i++) {
    const j=base+i, k=j*3, p=i*3;
    // Joint transforms are affine. No homogeneous divide is needed for
    // the thousands of vertices on each hair, eye and sleeve.
    const px=xyz[p],py=xyz[p+1],pz=xyz[p+2];
    v.x=e[0]*px+e[4]*py+e[8]*pz+e[12];
    v.y=e[1]*px+e[5]*py+e[9]*pz+e[13];
    v.z=e[2]*px+e[6]*py+e[10]*pz+e[14];
    if (Math.abs(v.y)<1e-7) v.y=0;
    v.toArray(position,k);
    bounds.expandByPoint(v);
    const x=normals[p],y=normals[p+1],z=normals[p+2];
    const nx=r[0]*x+r[3]*y+r[6]*z,ny=r[1]*x+r[4]*y+r[7]*z,nz=r[2]*x+r[5]*y+r[8]*z;
    const scale=127/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1);
    normal[k]=Math.round(scale*nx);
    normal[k+1]=Math.round(scale*ny);
    normal[k+2]=Math.round(scale*nz);
    joints[j*4]=joint;
    weights[j*4]=255;
  }
}

function copyIndices(src:THREE.TypedArray,base:number,cursor:number,faces:Uint16Array|Uint32Array) {
  for(let i=0;i<src.length;i++) faces[cursor++]=src[i]+base;
  return cursor;
}

/** The festival and its street performers share the town sculpt, including
 * the original eye, jaw and foot pivots. Never transform the source buffers:
 * the wardrobe shares its positions and normals with the other districts. */
export function bakePinkResident(style: TravellerId, palette: Record<string,string>,
  paint: THREE.MeshLambertMaterial, dress?: Dress): THREE.BufferGeometry {
  return finish(assemblePinkResident(style,palette,paint,dress));
}

export function* assemblePinkResident(style: TravellerId, palette: Record<string,string>,
  paint: THREE.MeshLambertMaterial, dress?: Dress, props?: Dress): Generator<void,THREE.BufferGeometry> {
  const root = new THREE.Group();
  try {
    const rig = dressTraveller(root,style,paint,palette);
    rig.lids.visible = false;
    yield;
    dress?.(rig,paint);
    if(props) {
      yield;
      props(rig,paint);
    }
    root.updateMatrixWorld(true);
    yield;
    return yield* mergeResident(root,rig);
  } finally {
    root.traverse(node=>{ if (node instanceof THREE.Mesh) node.geometry.dispose(); });
  }
}

function* mergeResident(root:THREE.Group,rig:AdventurerRig):Generator<void,THREE.BufferGeometry> {
  const parts: THREE.Mesh[] = [];
  let vertices = 0, indices = 0;
  root.traverseVisible(node => {
    if (!(node instanceof THREE.Mesh)) return;
    parts.push(node);
    vertices += node.geometry.attributes.position.count;
    indices += node.geometry.index?.count ?? node.geometry.attributes.position.count;
  });
  const position = new Float32Array(vertices*3), normal = new Int8Array(vertices*3);
  const color = new Float32Array(vertices*3), uv = new Float32Array(vertices*2);
  const joints = new Uint8Array(vertices*4), weights = new Uint8Array(vertices*4);
  const faces = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  const bounds = new THREE.Box3(), v = new THREE.Vector3(), n = new THREE.Matrix3();
  const batch={v,n,bounds,position,normal,joints,weights};
  let base = 0, cursor = 0;
  for (const part of parts) {
    const g = part.geometry, a = g.attributes, size = a.position.count;
    // Resident swatches are already linear RGB. Only the small hand-held
    // objects use the market's four-channel packed pigment attribute.
    const tint = a.color ?? a.pigment;
    if (tint.itemSize===3 && tint.array instanceof Float32Array) color.set(tint.array,base*3);
    else for (let i=0;i<size;i++) {
      const k=3*(base+i);
      color[k]=tint.getX(i);
      color[k+1]=tint.getY(i);
      color[k+2]=tint.getZ(i);
    }
    writePoints(part,base,batch);
    if (a.uv) uv.set(a.uv.array,base*2);
    if (g.index) cursor=copyIndices(g.index.array,base,cursor,faces);
    else for (let i=0;i<size;i++) faces[cursor++]=base+i;
    base+=size;
    yield;
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position',new THREE.BufferAttribute(position,3));
  shape.setAttribute('normal',new THREE.BufferAttribute(normal,3,true));
  shape.setAttribute('color',new THREE.BufferAttribute(color,3));
  shape.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  shape.setAttribute('skinIndex',new THREE.BufferAttribute(joints,4));
  shape.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4,true));
  shape.setIndex(new THREE.BufferAttribute(faces,1));
  shape.userData.streetPivots=pivots(rig,0,1);
  shape.userData.handGrips=[rig.hand_l,rig.hand_r].map(hand=>
    new THREE.Vector3(0,-.046,.001).applyMatrix4(hand.matrixWorld));
  shape.boundingBox=bounds;
  shape.boundingSphere=bounds.getBoundingSphere(new THREE.Sphere());
  return shape;
}

// Only the index buffer changes at a distance. Keep the colour seams of
// the coat and the moving eyes separate from the cheeks when clustering.
export function distantShape(shape: THREE.BufferGeometry) {
  return finish(assembleDistantShape(shape));
}

export function* assembleDistantShape(shape:THREE.BufferGeometry):Generator<void,THREE.BufferGeometry> {
  const a=shape.attributes, pos=a.position, cells=new Map<number,number>();
  const Index=pos.count>65535 ? Uint32Array : Uint16Array;
  const remap=new Index(pos.count);
  const xyz=pos.array,joints=a.skinIndex.array,uv=a.uv.array;
  for (let start=0;start<pos.count;start+=2048) {
    const limit=Math.min(start+2048,pos.count);
    for (let i=start;i<limit;i++) {
      const bone=joints[i*4];
      const resolution=bone===3 || bone===4 ? 38 : 14;
      const cell=(((bone*16-uv[i*2])*64+Math.round(xyz[i*3]*resolution))*128+
        Math.round(xyz[i*3+1]*resolution))*64+Math.round(xyz[i*3+2]*resolution);
      const first=cells.get(cell);
      if (first===undefined) cells.set(cell,i);
      remap[i]=first??i;
    }
    yield;
  }
  const faces=shape.index!.array, reduced=new Index(faces.length);
  let end=0;
  const stride=3*8192;
  for(let start=0;start<faces.length;start+=stride) {
    const limit=Math.min(start+stride,faces.length);
    for (let i=start;i<limit;i+=3) {
      const u=remap[faces[i]], v=remap[faces[i+1]], w=remap[faces[i+2]];
      if (u===v || v===w || u===w) continue;
      reduced[end++]=u; reduced[end++]=v; reduced[end++]=w;
    }
    yield;
  }
  const far=new THREE.BufferGeometry();
  for (const name of Object.keys(a)) far.setAttribute(name,a[name]);
  far.setIndex(new THREE.BufferAttribute(reduced.slice(0,end),1));
  far.userData=shape.userData;
  far.boundingBox=shape.boundingBox;
  far.boundingSphere=shape.boundingSphere;
  return far;
}

// Coat, piping, hair, complexion and shoulder silk. The ninth look is
// the strolling lute player. Keep neighbouring stalls distinct at dusk.
const looks = [
  ['rowan','porter', '#db234e','#ffe07d','#231e46','#ffcfab','#ff7d93'],
  ['reef', 'grower', '#078c86','#ffcf52','#c04420','#efa477','#f55b25'],
  ['dusk', 'weaver', '#8a3fa8','#ffc983','#dedbfc','#e4a573','#2446a6'],
  ['alder','scribe', '#b83b20','#ffb95c','#f5dfb7','#d38c63','#255054'],
  ['reef', 'porter', '#194baa','#ffbc40','#24182c','#f5b484','#ba2340'],
  ['clover','grower','#f45873','#ffe19d','#e97819','#ffd7b0','#a71845'],
  ['dusk', 'weaver', '#008775','#ffcf48','#153553','#e7ac86','#55218a'],
  ['reef', 'porter', '#ce3c28','#96f5cc','#7e3120','#f6b98b','#22459b'],
  ['dusk','minstrel','#5840af','#ffd67c','#fab657','#ffcea2','#067e8c'],
] as const satisfies readonly (readonly [TravellerId, Trade, string,string,string,string,string])[];

const gold='#ffc157', ivory='#ffedc7', cherry='#ce3b56';
function blossom(c: Craft,x:number,y:number,z:number,r:number,petal:string) {
  for (let i=0;i<5;i++) {
    const t=i*Math.PI*.4;
    c.puff(petal,x-r*Math.sin(t),y+r*Math.cos(t),z,.69*r,r,.42*r,0,t);
  }
  c.puff(gold,x,y,z+.48*r,.55*r);
}

// Sweep a coloured profile around the hair, leaving the eyes and brows
// below the brim. Each adjacent pair of rings is one band of silk or straw.
function hat(c:Craft,profile:readonly [number,number,string][]) {
  const point=(i:number,r:number,y:number):Point=>[Math.sin(i*Math.PI/10)*r,y,Math.cos(i*Math.PI/10)*r];
  for(let row=1;row<profile.length;row++) {
    const [r,y]=profile[row-1],[u,h,ink]=profile[row];
    for(let j=0;j<20;j++) c.panel(ink,0,point(j,r,y),point(j+1,r,y),point(j+1,u,h),u ? point(j,u,h) : undefined);
  }
}

const bun=new THREE.SphereGeometry(1,12,7);
const ink='#231739',jade='#20e1c5', vermilion='#eb2d41';
/** Hair ornaments and crossed collars share the bones and draw of the
 * original costume. The acrobats can use them without changing arm reach. */
export function dressFestivalGuest(rig:AdventurerRig,paint:THREE.MeshLambertMaterial,
  look:number,palette:Record<string,string>) {
  const {trim,hair,coat,cape}=palette;
  const c=new Craft(false);
  function tassel(s:number,y:number,z:number,colour:string) {
    c.beam(gold,[s,y,z],[s,y-.184,z],.012);
    c.puff(ivory,s,y-.116,z,.027);
    c.jewel(colour,s,y-.21,z,.04,.071,.04);
  }
  switch(look) {
    case 0: // Plum flowers on paired silk-wrapped buns.
      for (const s of [-1,1]) {
        c.plant(bun,hair,0,s*.388,.926,-.078,.223,.217,.212);
        c.ring(vermilion,s*.38,.93,-.078,.213,0,1.18);
        blossom(c,s*.442,.895,.167,.091,s<0 ? ivory : vermilion);
        tassel(s*.542,.857,.15,gold);
      }
      break;
    case 1: // A confectioner's high knot and two ends of his head scarf.
      c.plant(bun,hair,0,0,1.086,-.118,.236,.187,.223);
      c.column(cape,0,1.067,-.118,.241,.103);
      c.beam(gold,[-.34,1.061,-.117],[.34,1.158,-.117],.034);
      hat(c,[[.52,.682,coat],[.515,.708,trim],[.46,.842,coat],[.445,.858,trim]]);
      c.jewel(gold,0,.756,.514,.068,.077,.03);
      for(const s of [-1,1]) c.pennant(coat,[.39,.79,-.331],[.441,.7,-.302],[.72,.645+s*.123,-.49]);
      break;
    case 2: // Silver chignon and a fan-shaped enamel comb.
      c.plant(bun,hair,0,0,.871,-.382,.391,.291,.308);
      for(let i=-3;i<=3;i++) {
        c.puff(i%2 ? jade : gold,i*.096,1.047-i*i*.011,.201,.062,.147,.041,0,-i*.183);
      }
      blossom(c,0,1.006,.236,.082,vermilion);
      for(const s of [-1,1])tassel(.49*s,.69,.241,jade);
      break;
    case 3: // The tea seller peers over wire spectacles above a white beard.
      hat(c,[[.51,.732,ink],[.501,.811,cape],[.494,.834,gold],[.358,1.046,ink],[.101,1.118,ink],[0,1.129,gold]]);
      c.puff(vermilion,0,1.131,0,.066);
      c.beam('#9b5525',[-.048,.378,.481],[.048,.378,.481],.015);
      for(const s of [-1,1]) {
        c.ring('#ac682d',s*.178,.371,.464,.137,.35*s);
        c.beam('#ac682d',[s*.306,.382,.408],[s*.481,.39,.083],.016);
        c.puff(hair,s*.089,.228,.408,.109,.038,.043,0,-s*.27);
      }
      c.plant(bun,hair,0,0,.057,.271,.178,.137,.077);
      c.puff(hair,0,-.052,.265,.099,.135,.061);
      break;
    case 4: // Winged black cap and a lacquered front tablet.
      hat(c,[[.52,.713,ink],[.504,.831,ink],[.503,.853,gold],[.419,1.103,ink],[0,1.133,ink]]);
      for(const s of [-1,1]) {
        c.puff(ink,s*.597,.828,-.199,.312,.084,.046,0,s*.113);
        c.beam(gold,[s*.478,.82,-.148],[s*.834,.86,-.164],.014);
        c.puff(hair,s*.098,.22,.409,.117,.033,.031,0,-s*.314);
      }
      c.box(gold,0,.826,.511,.111,.148,.033);
      c.jewel(jade,0,.823,.535,.051,.066,.024);
      break;
    case 5: // Bow above each plait, with a folded trailing ribbon.
      for(const s of [-1,1]){
        for(const t of [-1,1])c.puff(t>0 ? cape : coat,.436*s,.775+t*.088,.261,.165,.084,.059,0,s*t*.76);
        c.pennant(cape,[.455*s,.747,.261],[.568*s,.715,.233],[.572*s,.388,.176]);
        blossom(c,.436*s,.773,.317,.052,ivory);
      }
      break;
    case 6: // Kingfisher comb, gold pin and graduated pendants.
      c.plant(bun,hair,0,-.23,1.005,-.124,.277,.217,.247);
      c.beam(gold,[-.445,.768,.238],[.68,.971,.128],.023);
      for(let i=0;i<5;i++) {
        c.puff(i%2 ? jade : '#368ae8',.211+i*.064,.922+.081*Math.sin(i*.86),.215,
          .066,.192,.038,0,-.09-i*.273);
      }
      blossom(c,.371,.883,.269,.109,gold);
      for(let i=0;i<3;i++)tassel(.495+.059*i,.854-.082*i,.203,jade);
      break;
    case 7: // Reed travelling hat with a braided edge and tied red cord.
      hat(c,[[.748,.788,ink],[.762,.811,cape],[.738,.831,gold],[.265,1.116,'#d98426'],
        [.232,1.137,coat],[.055,1.236,'#ffbd48'],[0,1.251,gold]]);
      for(const s of [-1,1])c.beam(vermilion,[s*.554,.794,.127],[s*.135,.03,.166],.022);
      break;
    default:
      c.plant(bun,hair,0,0,1.105,-.157,.257,.211,.229);
      c.column(cape,0,1.093,-.13,.255,.171);
      c.column(gold,0,1.158,-.13,.262,.028);
      c.beam(gold,[-.39,1.038,-.054],[.436,1.163,-.068],.024);
      tassel(.412,1.17,-.06,jade);
  }
  // Match the sculpt's finish codes so that a different hair dye follows
  // a topknot or beard while the gold wire and tassels keep their colour.
  const cap=c.finish(),pigment=cap.attributes.pigment;
  const hairTint=new THREE.Color(hair),uv=new Float32Array(pigment.count*2);
  for(let i=0;i<pigment.count;i++){
    const isHair=Math.abs(pigment.getX(i)-hairTint.r)<.002 &&
      Math.abs(pigment.getY(i)-hairTint.g)<.002 && Math.abs(pigment.getZ(i)-hairTint.b)<.002;
    uv[2*i]=isHair ? -2 : -3;
    uv[2*i+1]=cap.attributes.position.getX(i)+.4*cap.attributes.position.getY(i);
  }
  cap.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  rig.head.add(new THREE.Mesh(cap,paint));
  const collar=new Craft(false);
  for(const s of [-1,1]) {
    const z=s>0 ? .214 : .201;
    collar.panel(s>0?ivory:trim,0,[s*.161,.166,.127],[s*.103,.191,.151],
      [-s*.065,-.035,z],[-s*.102,-.079,.155]);
    collar.beam(gold,[s*.152,.164,.13],[-s*.094,-.065,z],.011);
  }
  collar.jewel(jade,-.074,-.051,.213,.023,.041,.019);
  rig.chest.add(new THREE.Mesh(collar.finish(),paint));
}

function costume(slot:number,paint:THREE.MeshLambertMaterial) {
  const [style,,coat,trim,hair,skin,cape]=looks[slot];
  const palette={...bind.palettes[style],coat,cape,trim,hair,skin,streak:trim};
  return assemblePinkResident(style,palette,paint,(rig,material)=>{
    rig.head.scale.multiplyScalar([.93,.838,.874,.865,.826,.95,.91,.853,.874][slot]);
    rig.upper_arm_l.rotation.set(slot===4 ? .055 : -.13,0,slot===4 ? -.16 : -.203);
    rig.upper_arm_r.rotation.z=.138;
    rig.forearm_l.rotation.x=slot===8 ? -1.25 : slot===4 ? -.95 : -1.44;
    rig.forearm_r.rotation.x=-.36;
    dressFestivalGuest(rig,material,slot,palette);
  },(rig,material)=>{
    // Resolve only the carrying hand before the final whole-rig pass.
    rig.hand_l.updateWorldMatrix(true,false);
    // The town's bolt of cloth, sealed bundle and lute already have
    // authored working poses. The other hands carry the day's wares.
    if (slot===2 || slot===7 || slot===8) {
      equip(rig,slot===2 ? 4 : slot===7 ? 0 : 5,material);
      return;
    }
    const c=new Craft(false);
    switch (slot) {
      case 0: // New Year's fortune sticks with a blossom at the knot.
        for (const s of [-1,0,1]) c.beam(ivory,[0,-.075,.04],[s*.096,.241,.04],.027);
        c.box(cherry,0,.048,.04,.155,.062,.061);
        blossom(c,0,.062,.085,.032,'#ff99bb');
        break;
      case 1: // An amber butterfly on a bamboo skewer.
        c.column('#cd8742',0,.105,.046,.012,.36);
        for(const s of [-1,1]) {
          c.puff('#ff9941',.06*s,.257,.046,.065,.09,.018,0,-s*.61);
          c.puff(gold,.049*s,.175,.046,.047,.054,.018);
          c.puff(ivory,.083*s,.27,.064,.019);
        }
        c.puff('#a04c20',0,.22,.064,.018,.069,.018);
        break;
      case 3:
        c.taper('#9de3d3',0,.044,.075,.091,.146);
        c.column(gold,0,.116,.075,.098,.016);
        c.column('#874026',0,.124,.075,.083,.009);
        c.beam('#86452a',[0,.116,.049],[.095,.235,.052],.018);
        break;
      case 4:
        c.column(gold,0,-.031,.046,.012,.14);
        c.marketLantern(0,-.255,.046,.32);
        break;
      case 5:
        c.column(ivory,0,.047,.058,.173,.027);
        c.column('#e89067',0,.093,.058,.117,.075);
        c.column('#ffdfc9',0,.135,.058,.124,.024);
        for(const s of [-1,0,1]) c.puff(cherry,s*.064,.168,.071,.033,.041,.033);
        break;
      case 6:
        c.beam(gold,[.039,-.095,.05],[-.066,.223,.05],.016);
        blossom(c,-.066,.22,.06,.058,'#ff86aa');
        blossom(c,.033,.167,.063,.035,ivory);
        break;
    }
    const item=new THREE.Mesh(c.finish(),material);
    // Preserve the grip in glove space but bake the prop facing upright.
    item.matrix.copy(rig.hand_l.matrixWorld).invert().setPosition(0,-.046,.001);
    item.matrixAutoUpdate=false;
    rig.hand_l.add(item);
  });
}

type Walk = readonly [x:number,z:number,meetX:number,meetZ:number,look:number,eyes:number];
// One lane per counter. Outer visitors browse, inner visitors watch the
// show or the fountain. They turn to meet, trade news, then part again.
// Each lane has room for a sidestep clear of both performance circles.
const walks:readonly Walk[]=[
  [-17.62,30.3,-13.3,29.6,6,1.6], [-8.15,34.6,-11.4,30.4,1,1.22],
  [-17.56,14.8,-13.5,16.6,5,1.32],[-8.35,16.9,-11.3,16.3,8,1.68],
  [-17.49,-.6,-13.4,-1.4,7,1.7], [-7.7,2.4,-11.48,-.8,3,1.57],
  [-17.6,-14.6,-13.5,-16.5,0,1.26],[-8,-19.6,-11.5,-17.4,2,1.72],
  [17.62,29.4,14.2,30.9,0,1.64], [8.2,33.4,12.2,31.3,7,1.55],
  [17.55,14.7,13.7,13.5,4,1.73], [7.75,13.2,11.65,13.7,1,1.28],
  [17.6,.64,13.55,1.6,2,1.69],   [7.7,-2.2,11.45,1.9,5,1.23],
  [17.45,-15.4,12.75,-14,3,1.67],[7.8,-19.6,10.7,-14.2,6,1.75],
  // Two front-row pairs watch the performers across the road. Two more
  // stroll up to the ends of the palace steps, clear of the ceremony.
  [-14.4,22.8,-11.7,22.4,2,1.71],[-8.1,22.1,-9.6,22.9,7,1.5],
  [15.4,7.2,13.45,7.7,8,1.76],[8.8,7.4,11.35,7.1,0,1.35],
  [-14.1,-23.4,-11.1,-23.6,4,1.79],[-8.3,-23.5,-9,-23.3,5,1.48],
  [13.8,-23.9,11.65,-23.3,1,1.74],[8.45,-23.5,9.55,-23.7,7,1.62],
];
const invitations=['抽一支花签，愿你新岁如意！','这只金蝴蝶，你喜欢吗？','挑条彩带，系个新年结。','暖暖手，再去看烟花吧。',
  '提一盏灯去逛夜市吧！','刚做好的红果小蛋糕。','簪朵花，讨个好彩头！','礼盒我替你扎好啦。'];
const greet=['新年好！','刚才那一招，你也看见了吧？','快看，灯都亮起来啦！','听说今晚有烟花呢。'];
const smooth=THREE.MathUtils.smoothstep, clamp=THREE.MathUtils.clamp;
const wrap=(a:number)=>Math.abs(a)<=Math.PI ? a : Math.atan2(Math.sin(a),Math.cos(a));
const envelope=(time:number,start:number,top:number,fall:number,end:number)=>
  smooth(time,start,top)*(1-smooth(time,fall,end));
function settle(joint:THREE.Bone,from:THREE.Quaternion,limit:number,follow:number) {
  const angle=joint.quaternion.angleTo(from);
  if(angle>.0001) joint.quaternion.slerp(from,1-Math.min(follow,limit/angle));
}

interface Outfit { near:THREE.BufferGeometry; far:THREE.BufferGeometry }

// The same cut can travel across the square without the shopkeeper's
// likeness following it. Only the colour stream is personal. Both levels
// still use the original positions, weights, UVs and triangle lists.
const swatches=[
  ['#96491d','#d92d69'],['#34477e','#fa7232'],['#5c3069','#04a184'],['#332552','#c4363e'],
  ['#173454','#039b93'],['#bcc5dc','#4a45b9'],['#ed802c','#1c6ea7'],['#223553','#c03c64'],
  ['#82316b','#008776'],['#db882b','#923e9e'],['#7d2728','#fc6723'],['#291432','#dd2060'],
  ['#54456e','#1874d2'],['#c72326','#7837c7'],['#d1b5a3','#2b8583'],['#73243b','#d94a34'],
  ['#874328','#174fa9'],['#2a2948','#c83463'],['#e49430','#b2286c'],['#643975','#247db7'],
  ['#564175','#037f70'],['#203651','#f17c2c'],['#873737','#674bd5'],['#eedc98','#008a9d'],
] as const;
function tintCloth(rgb:Float32Array,uv:THREE.TypedArray,hair:THREE.Color,silk:THREE.Color,peak:number) {
  for(let i=0;i<rgb.length/3;i++) {
    const finish=uv[2*i],j=i*3;
    if(finish!==-2 && finish!==-5) continue;
    const value=Math.max(rgb[j],rgb[j+1],rgb[j+2]);
    if(finish===-2) {
      const t=Math.min(1.25,value/peak);
      rgb[j]=hair.r*t;rgb[j+1]=hair.g*t;rgb[j+2]=hair.b*t;
    } else if(value<.86) {
      const t=.45+.49*value;
      rgb[j]=.19*rgb[j]+silk.r*t;
      rgb[j+1]=.19*rgb[j+1]+silk.g*t;
      rgb[j+2]=.19*rgb[j+2]+silk.b*t;
    }
  }
}
function visitorOutfit(base:Outfit,look:number,index:number):Outfit {
  const [h,d]=swatches[index],hair=new THREE.Color(h),silk=new THREE.Color(d);
  const source=new THREE.Color(looks[look][4]);
  const a=base.near.attributes,rgb=(a.color.array as Float32Array).slice();
  tintCloth(rgb,a.uv.array,hair,silk,Math.max(source.r,source.g,source.b));
  const colour=new THREE.BufferAttribute(rgb,3);
  function dye(shape:THREE.BufferGeometry) {
    const g=new THREE.BufferGeometry();
    for(const name of Object.keys(a))g.setAttribute(name,name==='color' ? colour : a[name]);
    g.setIndex(shape.index);
    g.userData=shape.userData;
    g.boundingBox=shape.boundingBox;
    g.boundingSphere=shape.boundingSphere;
    return g;
  }
  return {near:dye(base.near),far:dye(base.far)};
}

// Object3D propagates a parent's forced world update even to invisible
// children. Skip the whole bone hierarchy until the pose or a parent
// actually changes. Re-entry always publishes a fresh pose.
class FestivalFigure extends StreetFigure {
  dirty=true;
  private readonly ownerMatrix=new THREE.Matrix4();
  override updateMatrixWorld(force?:boolean) {
    if(!this.visible) return;
    if(!this.dirty && !this.matrixWorldNeedsUpdate && this.parent &&
       this.ownerMatrix.equals(this.parent.matrixWorld)) return;
    super.updateMatrixWorld(force);
    if(this.parent) this.ownerMatrix.copy(this.parent.matrixWorld);
    this.dirty=false;
  }
}

interface Guest {
  actor:StreetActor;
  body:FestivalFigure;
  outfit:Outfit;
  arm:THREE.Bone;
  elbow:THREE.Bone;
  bird?:THREE.Mesh;
  grip:THREE.Vector3;
  leg?:Walk;
  watch:number;
  direction:number;
  partner:number;
  tempo:number;
  delay:number;
  shift:number;
  chestY:number;
  swivel:number;
  spin:number;
  away:number;
  skip:number;
}

// A shared, feathered contact patch keeps shoes grounded on the bright
// paving, including on phones where residents do not cast shadow maps.
export function contactShapes(count:number) {
  const g=new THREE.CircleGeometry(1,16).rotateX(-Math.PI/2);
  const rgba=new Float32Array(g.attributes.position.count*4).fill(1);
  for (let i=7;i<rgba.length;i+=4) rgba[i]=0;
  g.setAttribute('color',new THREE.BufferAttribute(rgba,4));
  const mat=new THREE.MeshBasicMaterial({color:0x552137,transparent:true,opacity:.38,
    vertexColors:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
  const dots=new THREE.InstancedMesh(g,mat,count);
  dots.frustumCulled=false;
  dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return dots;
}

const deferred=Symbol('assemble');

export class PinkCrowd {
  readonly group=new THREE.Group();
  private readonly paint=figurePaint('#ffffff','story',{vertexColors:true,side:THREE.DoubleSide});
  private readonly plumage=marketPaint();
  private readonly birds=familiarShape();
  private readonly people:Guest[]=[];
  private readonly outfits:Outfit[]=[];
  private readonly shadows=contactShapes(8+walks.length);
  private readonly matrix=new THREE.Matrix4();
  private readonly frustum=new THREE.Frustum();
  private readonly bounds=new THREE.Sphere();
  private readonly viewer=new THREE.Vector3();
  private readonly point=new THREE.Vector3();
  private readonly previousArm=new THREE.Quaternion();
  private readonly previousElbow=new THREE.Quaternion();
  private readonly previousHead=new THREE.Quaternion();
  private readonly clocks=[4.6,12.8,1.7,9.1,14.8,3.1,10.3,6.7,14.7,16.9,15.8,13.6];
  private age=0;
  private cheering=10;
  private reduced?:boolean;
  private closed=false;

  constructor(private readonly compact:boolean,mode?:typeof deferred) {
    this.group.name='新岁花市 · 来客与灵雀';
    this.group.add(this.shadows);
    if(mode!==deferred) {
      try { finish(this.populate()); }
      catch(err) { this.dispose(); throw err; }
    }
  }

  /** The stage advances as many steps as fit its current frame. Until the
   * final return, closing this iterator owns cleanup of the entire crowd. */
  static *assemble(compact:boolean):Generator<void,PinkCrowd> {
    const crowd=new PinkCrowd(compact,deferred);
    let complete=false;
    try {
      yield;
      yield* crowd.populate();
      complete=true;
      return crowd;
    } finally {
      if(!complete) crowd.dispose();
    }
  }

  private *populate():Generator<void,void> {
    // Town tools install a second dye pass on their assembly material.
    // Keep it off the final festival paint so the silks keep their hues.
    const tailor=new THREE.MeshLambertMaterial();
    try {
      for (let i=0;i<looks.length;i++) {
        const near=yield* costume(i,tailor);
        let far:THREE.BufferGeometry|undefined;
        try {
          far=yield* assembleDistantShape(near);
          this.outfits.push({near,far});
        } finally {
          if(!far) near.dispose();
        }
        yield;
      }
    } finally {
      tailor.dispose();
    }
    const shopOrder=[0,2,4,6,1,3,5,7] as const;
    for(let i=0;i<8;i++) {
      const spot=shops[shopOrder[i]];
      const kx=spot.sx+Math.sin(spot.yaw)*1.5;
      const kz=spot.sz+Math.cos(spot.yaw)*1.5;
      this.add(i,kx,kz,spot.yaw,[1.79,1.83,1.76,1.78,1.83,1.75,1.79,1.81][i]);
      yield;
    }
    for(let i=0;i<walks.length;i++) {
      const path=walks[i], [x,z,,,look,height]=path;
      const side=Math.sign(x);
      const watch=i>=16 ? Math.atan2((i<18 ? 10 : i<20 ? -10 : 0)-x,(i<18 ? 19 : i<20 ? 11 : -20)-z) :
        i%2===0 ? side*Math.PI/2 : Math.atan2(
        (i===3 ? -10 : i===11 ? 10 : 0)-x,
        (i===3 ? 11 : i===11 ? 19 : z< -12 ? -20 : 0)-z);
      this.add(look,x,z,watch,height,path);
      yield;
    }
    this.update(0,new THREE.Vector3(0,0,27),false);
  }

  private add(look:number,x:number,z:number,yaw:number,eyes:number,leg?:Walk) {
    const slot=this.people.length;
    const outfit=leg ? visitorOutfit(this.outfits[look],look,slot-8) : this.outfits[look];
    if(leg) this.outfits.push(outfit);
    const body=new FestivalFigure(outfit.near,this.paint);
    const person:StreetActor['person']={
      x,z,y:0,yaw,slot,trade:looks[look][1],district:'云冠王城',street:'cloud-crown',
      id:'pink-festival-'+slot,name:leg ? '新年访客' : '花市摊主',
      line:leg ? greet[slot%greet.length] : invitations[slot],
      errand:leg ? {to:[],meet:slot^1} : undefined,
    };
    const actor:StreetActor={person,x,z,y:0,yaw,route:[],goal:0,direction:1,speed:0,
      manner:!leg ? 'host' : eyes<1.4 ? 'child' : look===3 ? 'elder' : 'resident',
      eyeHeight:eyes,action:'work',phase:slot*1.743,blend:0,stride:0,hold:0,wait:0,offset:0,side:0,
      addressed:false,reply:4,emphasis:0,turn:0,pitch:0,birdCall:0};
    body.name=person.name+' · '+(slot+1);
    body.fitEyeHeight(eyes);
    if(!leg) body.scale.x=body.scale.z=body.scale.y*(look===3 ? .86 : .93);
    body.position.set(x,0,z);
    body.rotation.y=yaw;
    this.group.add(body);
    const arm=body.skeleton.getBoneByName('upper_arm_r')!;
    const elbow=body.skeleton.getBoneByName('forearm_r')!;
    const data=outfit.near.userData;
    const grip=data.handGrips[1].clone().sub(data.streetPivots[8]);
    let bird:THREE.Mesh|undefined;
    if (slot===9 || slot===13 || slot===19 || slot===23) {
      bird=new THREE.Mesh(this.birds,this.plumage);
      bird.name='衔愿灵雀';
      bird.scale.setScalar(.68+.047*(slot%5));
      this.group.add(bird);
    }
    const other=leg && walks[(slot-8)^1];
    const variation=(slot*17%31)/31;
    this.people.push({actor,body,outfit,arm,elbow,bird,grip,leg,watch:yaw,away:0,skip:0,
      tempo:.91+.17*variation+(eyes<1.4 ? .085 : look===3 ? -.055 : 0),
      delay:(slot*13%37)*.013,shift:((slot^(slot>>1))&1) ? .26+.31*variation : 0,
      chestY:body.skeleton.bones[1].position.y,swivel:0,spin:0,
      direction:leg ? Math.atan2(leg[2]-x,leg[3]-z) : yaw,
      partner:leg && other ? Math.atan2(other[2]-leg[2],other[3]-leg[3]) : yaw});
  }

  celebrate() {
    if (this.closed || this.reduced) return;
    if(this.cheering>4.55) this.cheering=0;
    else if(this.cheering>1.3 && this.cheering<3.05) this.cheering=1.3;
  }

  private walk(g:Guest,feet:THREE.Vector3,dt:number,opening:boolean,response:number) {
    const a=g.actor, path=g.leg!;
    const x=path[0],z=path[1],u=path[2],v=path[3],pair=(a.person.slot-8)>>1;
    const travel=4.4+.29*(pair%4), talk=4.1+.37*(pair%3);
    const depart=travel+talk, period=depart+travel+4.8;
    // Friends share their meeting window but alternate who sets off first.
    const t=(this.clocks[pair]+g.shift)%period;
    const f=envelope(t,0,travel,depart,depart+travel);
    const busy=t<travel || t>=depart && t<depart+travel;
    const chatting=t>=travel && t<depart;
    const nextX=x+(u-x)*f, nextZ=z+(v-z)*f;
    // Keep the whole main walk open. A visitor yields along their own
    // side of the street without registering an obstacle on the map.
    const dx=nextX-feet.x,dz=nextZ-feet.z;
    const near=Math.abs(feet.y)<2 && dx*dx+dz*dz<1.65**2;
    if (near && !g.away) g.away=Math.sign(dz) || 1;
    if (!near) g.away=0;
    const target=g.away*1.16*(1-smooth(Math.abs(dx),.4,1.65));
    a.offset+=clamp((target-a.offset)*response,-dt*2.9,dt*2.9);
    const sx=nextX-a.x,sz=nextZ+a.offset-a.z;
    a.x=nextX;
    a.z=nextZ+a.offset;
    const speed=dt>0 ? Math.min(1,Math.sqrt(sx*sx+sz*sz)/dt*.8) : 0;
    a.blend=opening ? 0 : THREE.MathUtils.lerp(a.blend,speed,response);
    a.action=near ? 'yield' : busy ? 'walk' : chatting ? 'chat' : 'work';
    // Start turning before a new step. The town rig turns each supporting
    // shoe independently and settles both heels at the end of the walk.
    if(t>period-.81 || t<travel) return g.direction;
    if(t>depart-.81 && t<depart+travel) return g.direction+Math.PI;
    if(chatting) return g.partner;
    return g.watch;
  }

  private fly(g:Guest,call:number,cheer:number) {
    const bird=g.bird!, a=g.actor, t=this.age+a.phase;
    const s=Math.sin(a.yaw), c=Math.cos(a.yaw);
    const side=.89+.13*Math.sin(t*2.1), forward=.25+.34*Math.cos(t*1.8);
    bird.position.set(a.x+c*side+s*forward,a.eyeHeight+.36+.15*Math.cos(t*3.57)+cheer*.78,
      a.z-s*side+c*forward);
    if (call>0) {
      // Stop at this group's frame. No parent traversal, inverse matrix
      // or scene-wide transform update is needed to find the palm.
      const p=this.point.copy(g.grip);
      for(let joint:THREE.Object3D|null=g.elbow;joint && joint!==this.group;joint=joint.parent) {
        p.multiply(joint.scale).applyQuaternion(joint.quaternion).add(joint.position);
      }
      p.y+=.19*bird.scale.y;
      bird.position.lerp(p,call);
    }
    bird.rotation.set(.06+.13*call,a.yaw-1.05+.26*Math.cos(t*1.8),.14*(1-call)*Math.sin(t*2.1));
    bird.morphTargetInfluences![0]=.5+.27*call+(.49-.43*call)*Math.sin(t*16.7);
  }

  private invite(g:Guest,cheer:number,t:number) {
    const {actor:a,arm,elbow,body}=g,i=a.person.slot;
    const bones=body.skeleton.bones;
    // The free palm turns up to welcome a customer, sweeps twice and
    // folds back to the chest. Give passers-by a quieter call in between.
    const notice=envelope(a.reply*g.tempo,.07,.64,1.25,1.85);
    const passing=envelope(t%(7+i*.31),.42,1.18,2.12,2.91);
    const greet=Math.max(notice,cheer,.78*passing);
    const beat=Math.sin(7.9*t),turn=.065*Math.sin(1.67*t);
    const raise=i===3 ? .69 : .85;
    arm.rotation.x=THREE.MathUtils.lerp(.47*arm.rotation.x-.062,-raise-.097*beat,greet);
    arm.rotation.z=THREE.MathUtils.lerp(.22*Math.tanh(arm.rotation.z/.34),.35+.127*beat,greet);
    elbow.rotation.x=THREE.MathUtils.lerp(.48*elbow.rotation.x-.47,-2.13+.098*beat,greet);
    // Keep the hanging lantern and its long tassel vertical when offered.
    bones[5].rotation.x*=i===4 ? .16 : .66;
    bones[1].rotation.y+=turn;
    bones[2].rotation.y-=turn*.56;
    bones[2].rotation.z+=.052*greet*Math.sin(t*3.26);
    if(!a.addressed) {
      bones[2].rotation.y+=.17*Math.sin(t*1.31);
      bones[4].scale.y+=passing*.82*Math.sin(t*10.6)**2;
    }
    return greet;
  }

  private balance(g:Guest,t:number,greet:number,cheer:number) {
    const a=g.actor,bones=g.body.skeleton.bones,chest=bones[1],head=bones[2];
    // Follow the solved gait. The pelvis, legs and planted boot transforms
    // remain untouched. The shoulder leads, then the gaze levels out.
    const breath=Math.sin(1.61*t),ease=1-.74*a.blend;
    const shift=Math.sin(.87*t+.27*breath)*ease;
    const step=chest.rotation.z*a.blend;
    const lean=(g.leg ? .036 : .022)*shift+.75*step;
    const bow=envelope(a.reply*g.tempo,.06,.38,.49,.89);
    const turn=.24*g.swivel+.037*shift;
    chest.position.set(-.36*lean,g.chestY+.006*breath-.009*bow,.009*greet);
    chest.rotation.set(chest.rotation.x+.014*breath+.047*bow-.032*cheer,
      chest.rotation.y+turn,chest.rotation.z+lean);
    head.rotation.set(head.rotation.x-.009*breath+.017*bow,
      head.rotation.y-.69*turn,head.rotation.z-.6*lean);
    // Glove and forearm share a joint. Supination follows the sweep,
    // with a smaller return motion as the fingers settle back down.
    if(greet>.001) {
      const loose=Math.sin(7.9*t-.74)*greet;
      g.elbow.rotation.set(g.elbow.rotation.x,.14*loose,.083*loose-.038*greet);
    }
  }

  update(dt:number,feet:THREE.Vector3,reduced:boolean,camera?:THREE.Camera) {
    if (this.closed) return;
    const opening=this.reduced===undefined;
    const changed=reduced!==this.reduced;
    dt=reduced || !Number.isFinite(dt) ? 0 : clamp(dt,0,.1);
    const held=!dt && !changed;
    this.reduced=reduced;
    this.age+=dt;
    this.cheering+=dt;
    const pause=envelope(this.cheering,.04,.65,3.25,4.35);
    if(camera) {
      // The stage may be under a transformed room. Keep the frustum in
      // the same local frame as the walking lanes, eyes and contact marks.
      this.group.updateWorldMatrix(true,false);
      camera.updateWorldMatrix(true,false);
      this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
        .multiply(this.group.matrixWorld);
      this.frustum.setFromProjectionMatrix(this.matrix,camera.coordinateSystem);
      this.viewer.setFromMatrixPosition(camera.matrixWorld)
        .applyMatrix4(this.matrix.copy(this.group.matrixWorld).invert());
    }
    const turnResponse=1-Math.exp(-9*dt),nodResponse=1-Math.exp(-8*dt),strideResponse=1-Math.exp(-12*dt);
    const spinResponse=turnResponse*(2-turnResponse);
    const range=this.compact ? 39 : 57,full=this.compact ? 12 : 20;
    const marks=this.shadows.instanceMatrix.array;
    let changedMarks=false;
    for(let i=0;i<this.clocks.length;i++) {
      const first=this.people[8+2*i].actor,second=this.people[9+2*i].actor;
      const stop=first.addressed || second.addressed;
      this.clocks[i]+=dt*(1-pause)*(stop ? 0 : 1);
    }
    let count=0;
    for(let slot=0;slot<this.people.length;slot++) {
      const g=this.people[slot];
      const {actor:a,body,bird,outfit}=g;
      const i=a.person.slot;
      let facing=g.leg ? this.walk(g,feet,dt,opening,strideResponse) : g.watch;
      const dx=feet.x-a.x, dz=feet.z-a.z, distance=dx*dx+dz*dz;
      const reach=g.leg ? 3.65 : 5.1;
      const close=Math.abs(feet.y)<2.6 && distance<(reach+(a.addressed ? .6 : 0))**2;
      if(close && !a.addressed && a.reply>=2.05) a.reply=0;
      a.addressed=close;
      a.reply+=dt;
      a.emphasis=1-smooth(a.reply,1.42,2.05);
      const cheer=envelope(this.cheering-g.delay,0,.74/g.tempo,2.68+.66*g.delay,4.02);
      const sky=cheer ? Math.atan2(-a.x,-13-a.z) : 0;
      if(close) {
        if(a.action!=='yield') a.action='listen';
        if(g.leg) facing=Math.atan2(dx,dz);
      } else if(!g.leg) a.action='work';
      if(cheer>.22) {
        a.action='listen';
        if(g.leg) facing=sky;
      }
      const delta=wrap(facing-a.yaw);
      // Let the eyes find the new direction before a planted foot turns.
      // Ease into rotation and land on the heading without overshooting.
      if(opening) a.yaw+=delta;
      else if(dt && (delta || g.spin)) {
        g.spin=THREE.MathUtils.lerp(g.spin,clamp(8*delta,-4.5,4.5),spinResponse);
        const change=g.spin*dt;
        if(Math.abs(delta)<1e-6 || Math.abs(change)>=Math.abs(delta) && delta*change>0) {
          a.yaw+=delta;
          g.spin=0;
        } else a.yaw+=change;
      }
      const moving=body.position.x!==a.x || body.position.z!==a.z;
      if(moving) {
        body.position.set(a.x,0,a.z);
        body.dirty=true;
      }
      if(body.rotation.y!==a.yaw) {
        body.rotation.y=a.yaw;
        body.dirty=true;
      }
      body.userData.action=cheer>.22 ? 'celebrate' : a.action;
      const wasVisible=body.visible;
      const shadow=!this.compact && distance<14**2;
      body.visible=distance<range*range;
      const threshold=full+(body.geometry===outfit.near ? 1 : 0);
      let detailDistance=distance;
      if(camera && body.visible) {
        // The posed body fits inside 2 m. Include the orbiting bird and
        // long shadows, plus a small overlap on leaving the camera edge.
        this.bounds.center.set(a.x,1.17,a.z);
        this.bounds.radius=(shadow ? 3.85 : bird ? 3.35 : 2.35)+(wasVisible ? .45 : 0);
        body.visible=this.frustum.intersectsSphere(this.bounds);
        const viewDistance=this.bounds.center.distanceToSquared(this.viewer);
        // The establishing shot starts well outside the gate. Keep the
        // usual follow-camera distance as an allowance for the near mesh.
        if(viewDistance>(threshold+9)**2) detailDistance=Math.max(distance,viewDistance);
      }
      if(bird) bird.visible=body.visible;
      if(body.visible) {
        body.geometry=detailDistance<threshold*threshold ? outfit.near : outfit.far;
        body.castShadow=shadow;
        const s=body.scale.x,k=16*count;
        if(marks[k+12]!==Math.fround(a.x) || marks[k+14]!==Math.fround(a.z) || marks[k]!==Math.fround(.51*s)) {
          this.matrix.makeScale(.51*s,1,.38*s).setPosition(a.x,.013,a.z);
          this.shadows.setMatrixAt(count,this.matrix);
          changedMarks=true;
        }
        count++;
      }
      // Keep the exact displayed pose on a motion-preference change.
      // Sampling a neutral pose here would reset the supporting leg.
      if (!dt && !opening && (wasVisible || !g.skip)) continue;
      const focus=close ? Math.atan2(dx,dz) : facing;
      const aim=wrap(focus-a.yaw)+(cheer ? cheer*wrap(sky-focus) : 0);
      const target=bird && !close ? envelope((this.age+a.phase)%8.4,1,2.21,3.76,4.77)*(1-cheer) : 0;
      const call=a.birdCall+=clamp(target-a.birdCall,-dt*1.95,dt*1.95);
      a.turn=THREE.MathUtils.lerp(a.turn,clamp(aim,-.68,.68),turnResponse);
      g.swivel=THREE.MathUtils.lerp(g.swivel,a.turn,.65*turnResponse);
      const nod=close ? clamp((a.eyeHeight-feet.y-1.63)*.39,-.24,.24) : .025;
      a.pitch=THREE.MathUtils.lerp(a.pitch,THREE.MathUtils.lerp(nod+.23*call,-.56-.26*g.delay,cheer),nodResponse);
      // Routes and responses always advance at game rate. Stagger distant
      // pose samples by character and stay below the foot solver's reset
      // interval even behind the camera. Re-entry is always sampled now.
      g.skip+=dt;
      if(!changed && !(body.visible && !wasVisible)) {
        if(held) continue;
        let rate=0;
        if(!body.visible) rate=10;
        else if(!moving && !bird && !close && !a.emphasis && a.blend<.05 && Math.abs(delta)<.0001) {
          if(detailDistance>30**2) rate=cheer ? 24 : 14;
          else if(detailDistance>(this.compact ? 16 : 22)**2 && !cheer) rate=18;
        }
        if(rate && g.skip+dt<.149 && (this.age*rate+a.phase)%1>=dt*rate) continue;
      }
      const elapsed=g.skip,maxAngle=Math.min(.31,7.1*elapsed);
      this.previousArm.copy(g.arm.quaternion);
      this.previousElbow.copy(g.elbow.quaternion);
      this.previousHead.copy(body.skeleton.bones[2].quaternion);
      // StreetFigure authors the elbow flexion only. Remove last frame's
      // festival twist before the base pose and arm limiter are evaluated.
      if(g.elbow.rotation.y || g.elbow.rotation.z) g.elbow.rotation.set(0,0,0);
      g.skip=0;
      body.dirty=true;
      body.perform(a,this.age+(i>>1)*.69,false);
      const t=this.age*g.tempo+a.phase;
      let greet=0;
      if(!g.leg) greet=this.invite(g,cheer,t);
      else {
        const fold=(.34+.14*(i%4))*(1-a.blend)*.72;
        const wave=envelope(a.reply*g.tempo,.12,.62,1.15,1.72)*(i%3 ? .71 : .3)*(1-.72*cheer);
        const lift=cheer*(i%4===0 ? .5 : .92+.18*g.delay);
        const beat=wave || lift || i>=24 ? Math.sin(7.9*t) : 0;
        const encore=i>=24 ? envelope(t%6.4,.14,.71,1.42,2.17)*(1-a.blend)*(1-cheer) : 0;
        greet=Math.max(wave,lift,encore);
        g.arm.rotation.x-=.63*call+.53*lift+.57*encore;
        g.arm.rotation.z+=wave+.92*lift+(.17*wave+.22*lift)*beat+.54*encore;
        g.elbow.rotation.x-=fold+call*.98+lift*.83+encore*(1.03+.16*beat);
      }
      this.balance(g,t,greet,cheer);
      // Town arm limits precede the festival gestures. Bound the combined
      // pose on the first full-motion ticks too, before resolving the perch.
      if(!opening && wasVisible) {
        const stride=g.tempo*elapsed;
        settle(body.skeleton.bones[2],this.previousHead,Math.min(.18,3.6*elapsed),1-1/(1+24*stride));
        settle(g.arm,this.previousArm,maxAngle,1-1/(1+28*stride));
        settle(g.elbow,this.previousElbow,maxAngle,1-1/(1+16*stride));
      }
      if (bird) this.fly(g,call,cheer);
    }
    this.shadows.count=count;
    this.shadows.visible=count>0;
    if(changedMarks) this.shadows.instanceMatrix.needsUpdate=true;
  }

  dispose() {
    if(this.closed) return;
    this.closed=true;
    this.group.removeFromParent();
    this.group.clear();
    for(const {body} of this.people) body.skeleton.dispose();
    for(const {near,far} of this.outfits) {near.dispose();far.dispose();}
    this.shadows.geometry.dispose();
    this.shadows.material.dispose();
    this.shadows.dispose();
    this.birds.dispose();
    this.plumage.dispose();
    this.paint.dispose();
    this.people.length=this.outfits.length=0;
  }
}

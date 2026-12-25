import * as THREE from 'three';
import { PetPlumage } from './PetPlumage';

type V = [number, number, number];
type Ring = [number, number, number, number, number]; // centre, half width, half depth
type Paint = THREE.MeshLambertMaterial;
type Pose = (time: number, impact: number) => void;
export const GUARDIAN_HEIGHT = 2.4;
const sides = [-1, 1];
const ink = '#201933', gold = '#f1ad48', straw = '#fff0bf', pearl = '#fffcf0';

/** One indexed colour batch per joint, shared cel shader. Local +Z is the face. */
class Coat extends PetPlumage {
  constructor() { super(12, 8); }

  // A banded, tapered section. Parallel transport keeps a curled tail from
  // turning inside out as its tangent passes the original depth axis.
  plume(path: Ring[], colors: string[], depthAxis: V = [0,0,1]) {
    const p: number[] = [], uv: number[] = [], rgb: number[] = [], indices: number[] = [];
    const points = path.map(([x,y,z]) => new THREE.Vector3(x,y,z));
    const depth = new THREE.Vector3(...depthAxis);
    const n = 12;
    for (let i=0; i<path.length; i++) {
      const tangent = new THREE.Vector3().subVectors(points[Math.min(i+1,path.length-1)],points[Math.max(i-1,0)]).normalize();
      const side = new THREE.Vector3().crossVectors(depth,tangent).normalize();
      depth.crossVectors(tangent,side).normalize();
      const color = new THREE.Color(colors[Math.min(i,colors.length-1)]);
      const [x,y,z,w,d] = path[i];
      for (let k=0; k<n; k++) {
        const a = k * Math.PI * 2/n;
        const pos = new THREE.Vector3(x,y,z)
          .addScaledVector(side,w*Math.cos(a)).addScaledVector(depth,d*Math.sin(a));
        p.push(pos.x,pos.y,pos.z);
        uv.push(k/n,i/(path.length-1));
        const light = .85 + .15*Math.sin(a);
        rgb.push(color.r*light,color.g*light,color.b*light);
        if (!i) continue;
        const left = (i-1)*n+k, right = (i-1)*n+(k+1)%n;
        indices.push(left,right,left+n, right,right+n,left+n);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setIndex(indices);
    g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    g.computeVertexNormals();
    this.parts.push(g);
  }

  shard(at: V, size: V, tilt: number, color: string, tip: string) {
    const g = new THREE.OctahedronGeometry(1);
    const p = g.attributes.position, rgb: number[] = [];
    const base = new THREE.Color(color), high = new THREE.Color(tip);
    for (let i=0; i<p.count; i++) {
      const c = base.clone().lerp(high,Math.max(0,p.getY(i))*.85);
      c.multiplyScalar(.73+.26*Math.max(0,p.getZ(i))+.08*p.getX(i));
      rgb.push(c.r,c.g,c.b);
    }
    g.setIndex(Array.from({length:p.count},(_,i)=>i));
    g.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
    g.scale(...size).rotateZ(tilt).translate(...at);
    this.parts.push(g);
  }

  eye(side: number, x: number, y: number, z: number, r: number, iris: string) {
    const s=side;
    this.add(ink,[s*x,y,z],[r,r*1.2,r*.52],[0,s*.24,-s*.13]);
    this.add(iris,[s*(x-.03*r),y-.06*r,z+.28*r],[r*.8,r*.99,r*.37],[0,s*.21,0]);
    this.add('#1b1730',[s*(x-.09*r),y+.12*r,z+.48*r],[r*.58,r*.81,r*.31]);
    this.add(pearl,[s*x-r*.22,y+r*.58,z+.71*r],[r*.25,r*.24,r*.15]);
    this.add(straw,[s*x+r*.18,y-r*.64,z+.61*r],[r*.13,r*.12,r*.08]);
  }
}

function jewel(root: THREE.Group, paint: Paint, position: V, size: V) {
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1),paint);
  crystal.name = 'guardian-heart';
  crystal.position.set(...position);
  crystal.scale.set(...size);
  root.add(crystal);
}

function bear(root: THREE.Group, fur: Paint, core: Paint): Pose {
  // The sanctuary target stays 2.4 units above the walking surface.
  root.position.y = 1.92 - GUARDIAN_HEIGHT;
  const slate='#35455c', basalt='#233049', jade='#37bcac', ice='#b6ffef', moss='#216276';
  const shell = new Coat();
  shell.add(slate,[0,-.34,-.14],[1.22,1.16,1.01]);
  shell.add(moss,[0,-.45,.41],[.89,.86,.59]);
  shell.add(straw,[0,-.67,.68],[.66,.59,.34]);
  shell.add(slate,[0,.39,.58],[1.12,.89,.87]);
  shell.add('#eac079',[0,.11,1.34],[.58,.39,.30]);
  shell.add(ink,[0,.2,1.59],[.24,.15,.14],[0,0,0],-.38);
  shell.add(ink,[0,-.026,1.614],[.024,.12,.022]);
  shell.add(gold,[0,-.35,1.01],[.94,.16,.16]);
  const paws: THREE.Mesh[]=[];
  for (const s of sides) {
    shell.add(basalt,[s*.83,1.01,.34],[.42,.43,.32]);
    shell.add('#e79460',[s*.85,1.03,.57],[.26,.27,.13]);
    shell.add('#18787f',[s*.57,.40,1.18],[.40,.37,.17],[0,s*.23,-s*.38]);
    shell.eye(s,.52,.40,1.356,.18,'#ffbb4a');
    shell.add(straw,[s*.54,.69,1.33],[.32,.084,.086],[0,s*.34,s*.33]);
    shell.add(ink,[s*.115,-.093,1.593],[.14,.022,.032],[0,0,s*.26]);
    shell.add(basalt,[s*.61,-1.33,.05],[.49,.52,.58],[-.23,0,0]);
    shell.add(slate,[s*.61,-1.62,.31],[.5,.31,.58]);
    for(let i=-1;i<=1;i++) shell.add(straw,[s*.61+i*.198,-1.63,.839],[.092,.086,.155]);
    const paw=new Coat();
    paw.add(basalt,[s*.18,-.49,.07],[.5,.84,.55],[0,0,s*.27]);
    paw.add('#49637a',[s*.32,-1,.23],[.53,.52,.60]);
    paw.add(jade,[s*.26,-.76,.2],[.536,.155,.60],[0,0,s*.17]);
    for (let i=-1;i<=1;i++) paw.add(straw,[s*.32+i*.212,-1.29,.61],[.1,.23,.14],[-.35,0,0],-.45);
    paw.shard([s*.28,.08,.13],[.51,.63,.51],-s*.56,moss,ice);
    paw.shard([s*.52,-.12,.49],[.23,.48,.22],-s*.94,jade,ice);
    const joint = paw.bake(root,fur);
    joint.position.set(s*.97,.02,.02);
    paws.push(joint);
    for (let i=0;i<3;i++) {
      shell.shard([s*(.35+i*.30),1.04-i*.14,-.43],[.38,.90-i*.09,.46],-s*(.22+.22*i),i%2?moss:jade,ice);
    }
  }
  shell.shard([0,1.17,-.22],[.39,.88,.39],0,moss,ice);
  shell.shard([0,.98,1.24],[.17,.23,.06],0,jade,ice);
  shell.shard([0,-.45,1.13],[.31,.36,.07],0,gold,straw);
  shell.bake(root,fur);
  jewel(root,core,[0,-.45,1.21],[.213,.266,.105]);
  return (t,hit)=>{
    for(let i=0;i<2;i++) {
      paws[i].rotation.x=-.19-.14*Math.sin(t*2.25+i*Math.PI)+hit*.35;
      paws[i].rotation.z=sides[i]*(.03+.07*Math.cos(t*2));
    }
  };
}

function ray(root: THREE.Group, fur: Paint, core: Paint): Pose {
  const navy='#193a68', cyan='#30b7d3', light='#a5ffef', blue='#2875a9', coral='#fa805b';
  const body=new Coat(), flippers: THREE.Mesh[]=[];
  body.add(navy,[0,0,0],[1.09,.65,1.3]);
  body.add(cyan,[0,.21,.15],[1.07,.59,1.19]);
  body.add(light,[0,-.18,.37],[1,.47,1.01]);
  body.add(pearl,[0,-.24,.57],[.82,.36,.843]);
  body.add(ink,[0,-.119,1.40],[.262,.043,.029]);
  body.plume([[0,.45,-.33,.01,.01],[0,.66,-.26,.19,.34],[0,1.07,-.49,.104,.21],[0,1.25,-.94,0,0]],
    [navy,blue,cyan,light]);
  for(const s of sides){
    body.eye(s,.47,.148,1.236,.215,'#387089');
    body.add(light,[s*.52,.47,1.094],[.25,.075,.075],[0,s*.49,s*.21]);
    body.add(coral,[s*.548,-.122,1.253],[.132,.052,.039],[0,s*.39,.03]);
    body.plume([[s*.48,-.09,.72,0,0],[s*.83,-.16,.96,.17,.21],[s*1.16,.03,1.26,.138,.15],
      [s*1.24,.29,1.51,.111,.101],[s*1.16,.42,1.69,0,0]],[navy,blue,cyan,light,pearl]);
    const fin=new Coat();
    fin.plume([[0,0,0,0,0],[s*.32,.04,0,1.01,.29],[s*.86,.13,-.09,.92,.239],
      [s*1.67,.29,-.23,.59,.16],[s*1.84,.37,-.35,.47,.13],[s*2.23,.61,-.48,.25,.092],
      [s*2.59,.97,-.86,0,0]], [navy,navy,blue,cyan,light,blue,cyan],[0,1,0]);
    fin.plume([[0,0,.65,0,0],[s*.58,.154,.91,.13,.125],[s*1.06,.218,.75,.108,.11],
      [s*1.65,.35,.34,.08,.08],[s*2.09,.54,-.10,.065,.06],[s*2.53,.92,-.76,0,0]],
      [navy,cyan,light,pearl,gold,coral],[0,1,0]);
    for(let i=0;i<3;i++){
      fin.add(light,[s*(.69+i*.28),.375+i*.025,.38-i*.20],[.08,.033,.18],[0,s*.73,0]);
      fin.plume([[s*(.42+i*.3),.05,-.31,0,0],[s*(.53+i*.34),.1,-.73,.22,.12],
        [s*(.71+i*.45),.08,-1.27,.183,.065],[s*(.89+i*.52),.07,-1.92+i*.27,0,0]],
        [navy,blue,cyan,light],[0,1,0]);
    }
    const wing=fin.bake(root,fur);
    wing.position.set(s*.63,0,-.03);
    flippers.push(wing);
    for(let i=0;i<3;i++)body.add(straw,[s*(.29+.18*i),.78-.075*i,.12-.10*i],[.07,.05,.1]);
  }
  body.add(gold,[0,-.57,.87],[.25,.18,.22]);
  body.add(navy,[0,-.83,.91],[.048,.32,.048]);
  body.add(gold,[0,-1.02,.91],[.177,.077,.173]);
  body.bake(root,fur);
  jewel(root,core,[0,-1.23,.91],[.207,.286,.207]);
  const tail=new Coat();
  tail.plume([[0,.13,.33,.02,.02],[0,.04,0,.37,.2],[0,0,-.63,.19,.13],[0,.15,-1.41,.089,.085],
    [0,.48,-2.08,.10,.09],[0,.64,-2.51,0,0]],[navy,blue,cyan,blue,light,light],[0,1,0]);
  const rudder=tail.bake(root,fur);
  rudder.position.z=-.94;
  return (t,hit)=>{
    root.position.y = .12 * Math.sin(t*2.6);
    for(let i=0;i<2;i++)flippers[i].rotation.z=sides[i]*(.31*Math.sin(t*2.6)-.13+hit*.26);
    rudder.rotation.y=.38*Math.sin(t*2.6-.73);
    rudder.rotation.x=.12*Math.cos(t*2.6);
  };
}

function fox(root: THREE.Group, fur: Paint, core: Paint): Pose {
  const plum='#3a2958', violet='#9765cc', pink='#eb98c7', mist='#efd9ff', wine='#512969';
  root.position.y = 1.64 - GUARDIAN_HEIGHT;
  const p = new Coat(), fans: THREE.Mesh[]=[];
  p.add(plum,[0,-.65,-.23],[.68,.93,.73],[-.18,0,0]);
  p.add(violet,[0,.33,.35],[1.04,.82,.82]);
  p.add(mist,[0,.045,.73],[.84,.54,.54]);
  p.add(pearl,[0,-.074,1.17],[.34,.19,.2]);
  p.add(ink,[0,.017,1.347],[.123,.08,.088],[0,0,0],-.46);
  for(const s of sides){
    p.plume([[s*.45,.53,.16,.01,.01],[s*.68,.84,.17,.459,.321],[s*.92,1.34,.118,.27,.181],
      [s*1.15,1.911,.014,0,0]],[violet,plum,violet,plum]);
    p.plume([[s*.5,.78,.428,0,0],[s*.72,.929,.46,.272,.085],[s*.92,1.391,.306,.139,.054],
      [s*1.09,1.75,.12,0,0]],[mist,mist,pink,wine]);
    p.add(plum,[s*.503,.348,1.029],[.298,.245,.087],[0,s*.45,s*.43]);
    p.eye(s,.47,.31,1.116,.161,'#57d8d9');
    p.add(pearl,[s*.469,.624,1.044],[.224,.057,.055],[0,s*.47,s*.46]);
    for(let i=0;i<2;i++) {
      p.add(mist,[s*.85,.03-.208*i,.688],[.181,.512-.09*i,.198],[0,0,-s*(1.19+.25*i)],.58);
      p.add(pink,[s*(.669+i*.119),.057,.99-.093*i],[.028,.086,.041],[0,s*.41,-s*.56]);
    }
    p.add(violet,[s*.46,-1.02,-.22],[.408,.471,.57]);
    p.add(mist,[s*.412,-1.442,.055],[.283,.226,.46],[-.17,0,0]);
    p.add(mist,[s*.533,-.528,.301],[.266,.582,.371],[-.42,0,-s*.76],.37);
    p.add(plum,[s*.258,-1.037,.412],[.185,.488,.222],[-.16,0,s*.115]);
    p.add(pearl,[s*.238,-1.446,.576],[.189,.197,.251]);
    p.add(gold,[s*.25,-1.295,.539],[.19,.081,.198]);
    p.add(gold,[s*.138,-.132,1.292],[.078,.018,.024],[0,0,s*.24]);
  }
  // A central plume and two swept brushes, each with a white tip.
  for(const s of [-1,0,1]){
    const curve=new Coat();
    const x=s||.48;
    curve.plume([[0,0,.15,0,0],[x*.656,-.212,-.32,.392,.4],
      [x*1.353,-.003,-.69,.51,.474],[x*1.72,.616,-.814,.52,.407],
      [x*1.964,1.108,-.66,.422,.338],[x*2.07,1.19,-.587,.392,.308],
      [x*2.19,1.642,-.39,.244,.192],[x*2.135,2.066,-.28,.085,.082],
      [x*1.958,2.245,-.14,0,0]], [plum,wine,violet,violet,pink,mist,pearl,mist,pink]);
    const tail=curve.bake(root,fur);
    tail.position.set(s*.22,-1.014,s?-.494:-1.021);
    if(!s)tail.scale.set(1,1.28,1);
    fans.push(tail);
  }
  p.add(gold,[0,-.575,.613],[.31,.28,.14]);
  p.shard([0,.804,1.005],[.151,.262,.072],0,gold,straw);
  p.bake(root,fur);
  jewel(root,core,[0,-.585,.783],[.173,.286,.116]);
  return (t,hit)=>fans.forEach((tail,i)=>{
    tail.rotation.z=.121*Math.sin(t*1.85+i*1.57)+(1-i)*hit*.21;
    tail.rotation.y=.166*Math.cos(t*1.85+i);
  });
}

function griffin(root: THREE.Group, fur: Paint, core: Paint): Pose {
  const cedar='#803b38', bronze='#be6133', vermilion='#dc5630', basalt='#352744', sand='#ffcb67';
  root.position.y = 1.84 - GUARDIAN_HEIGHT;
  const p=new Coat(), wings: THREE.Mesh[]=[];
  p.add(cedar,[0,-.56,-.239],[.813,.891,.981]);
  p.add(bronze,[0,-.561,.278],[.788,.882,.657]);
  p.add(straw,[0,.413,.427],[.899,.853,.818]);
  p.add(pearl,[0,.323,.67],[.826,.663,.649]);
  for(const s of sides) {
    for(let i=0;i<3;i++){
      p.add(i%2?sand:bronze,[s*(.55+i*.146),.718-i*.259,.324],
        [.177,.685,.263],[-.325,0,-s*(.48+.225*i)],.66);
      p.add(i%2?straw:pearl,[s*(.478+i*.108),-.139-i*.148,.566],
        [.183,.467,.219],[-.256,0,-s*(.78+i*.196)],-.55);
    }
    p.add(basalt,[s*.428,.464,1.039],[.322,.247,.254],[0,s*.4,s*.48]);
    p.eye(s,.403,.412,1.218,.175,'#ffa134');
    p.add(gold,[s*.478,.701,1.126],[.397,.087,.113],[0,s*.325,s*.42]);
    p.add(cedar,[s*.47,-1.15,-.483],[.401,.583,.604],[-.27,0,-s*.33]);
    p.add(bronze,[s*.34,-1.25,.306],[.264,.517,.323],[-.281,0,s*.099]);
    p.add(gold,[s*.301,-1.486,.392],[.281,.155,.363]);
    for(let i=-1;i<=1;i++){
      p.add(sand,[s*.321+.15*i,-1.679,.566],[.112,.161,.236],[-.137,0,0]);
      p.add(basalt,[s*.321+.15*i,-1.75,.716],[.077,.16,.14],[-.59,0,0],-.52);
    }
    p.add(gold,[s*.36,-.48,.866],[.511,.12,.125],[0,s*.434,s*.496]);
    const wing=new Coat();
    for(let j=0;j<5;j++){
      const tilt = .768+j*.246;
      const length=1.39-.09*j;
      wing.add(basalt,[s*(.364+Math.sin(tilt)*length*.74),Math.cos(tilt)*length-.23*j,-.34-.06*j],
        [.285,length,.191],[-.284,0,-s*tilt],.54);
      wing.add(j%2?bronze:vermilion,[s*(.361+Math.sin(tilt)*length*.621),Math.cos(tilt)*length*.89-.209*j,-.218-.06*j],
        [.214,length*.85,.185],[-.218,0,-s*tilt],.48);
      wing.add(sand,[s*(.329+Math.sin(tilt)*length*.447),Math.cos(tilt)*length*.683-.18*j,-.031-.056*j],
        [.129,length*.534,.113],[-.164,0,-s*tilt],.35);
    }
    wing.add(cedar,[s*.344,.12,-.099],[.508,.782,.379],[0,0,-s*.83]);
    wing.add(gold,[s*.455,.274,.182],[.464,.577,.165],[0,0,-s*.93]);
    wing.add(cedar,[s*.49,.209,.293],[.348,.437,.077],[0,0,-s*.93]);
    wing.shard([s*.502,.229,.373],[.139,.318,.063],-s*.92,sand,pearl);
    const joint=wing.bake(root,fur);
    joint.position.set(.58*s,-.202,-.23);
    wings.push(joint);
  }
  // Curved beak and a three-bladed crown over the central jewel.
  p.plume([[0,.559,1.183,0,0],[0,.409,1.36,.266,.139],[0,.23,1.472,.223,.164],
    [0,.039,1.518,.131,.116],[0,-.096,1.395,0,0]], [sand,gold,gold,bronze,basalt]);
  for (const s of [-1,0,1]) {
    p.add(s?gold:vermilion,[s*.282,1.135,.239],[.153,s?.586:.796,.222],[-.541,0,-s*.421],.49);
  }
  p.shard([0,.932,1.046],[.154,.294,.089],0,vermilion,straw);
  p.shard([0,-.602,1.018],[.37,.428,.092],0,bronze,sand);
  p.bake(root,fur);
  jewel(root,core,[0,-.602,1.127],[.24,.33,.18]);
  return (t,hit)=>wings.forEach((wing,i)=>{
    wing.rotation.z=sides[i]*(.134*Math.sin(t*2.4)-.031+hit*.16);
    wing.rotation.y=sides[i]*(.153+.148*Math.sin(t*2.4-.65));
  });
}

const guardians = new Map<string, typeof bear>([
  ['sanctuary-elite-cavern', bear],
  ['sanctuary-elite-grotto', ray],
  ['sanctuary-elite-illusion', fox],
  ['sanctuary-elite-ruins', griffin],
]);

// The two lobes sit under the paws, independent of recoil or a flying ray's heave.
// Only the small horizontal patch of walkable stone receives this ambient occlusion.
function contact(group: THREE.Group, spread: number) {
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.8), new THREE.ShaderMaterial({
    depthWrite: false, transparent: true,
    uniforms: { spread: { value: spread } },
    vertexShader: `
      varying vec2 local;
      void main() {
        local=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 local;
      uniform float spread;
      void main() {
        float base=1.-smoothstep(0.,1.,length(local/vec2(1.8,1.4)));
        vec2 p=vec2(abs(local.x)-spread,local.y+0.4);
        float sole=1.-smoothstep(0.,0.62,length(p));
        float opacity=spread>0. ? 0.39*base+0.42*sole : 0.22*base;
        gl_FragColor=vec4(0.012,0.016,0.043,opacity);
      }`
  }));
  patch.name='guardian-contact';
  patch.position.y=-GUARDIAN_HEIGHT+.028;
  patch.rotation.order='YXZ';
  patch.rotation.x=-Math.PI/2;
  patch.raycast=()=>{};
  group.add(patch);
  return patch;
}

export function guardianFor(id: string) {
  const make = guardians.get(id);
  if (!make) return;
  return (group: THREE.Group, root: THREE.Group, fur: Paint, core: Paint): Pose => {
    const animate=make(root,fur,core);
    const shade=contact(group,make===ray ? 0 : make===bear ? .61 : .31);
    return (time,impact)=>{
      shade.rotation.y=root.rotation.y;
      animate(time,impact);
    };
  };
}

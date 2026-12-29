import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { painterlyAir } from './air';
import { broadleafCrown, createCrownDepthMaterial, createCrownMaterial } from './crowns';
import { barkMaterial, Branches } from './branches';
import { createCutStone, pointedArch } from './cutStone';
import { createPieceMaterial, MasonryBatch } from './masonry';
import { shadowed, SOLID_LIGHT } from './paint';
import { WIND_FIELD } from './meadowPlacement';
import { SUN_DIAL, type GroveSurface } from '../heroSites';
import { relicPaint } from './relic';

type Parts = THREE.BufferGeometry[];
const turn = Math.PI / 4;

/** One draw per pigment. Keep the roof instances and brush centres in their native layouts. */
function assemble(parent: THREE.Group, name: string, parts: Parts, material: THREE.Material) {
  const geometry = parts.length > 1 ? mergeGeometries(parts, false) : parts[0];
  if (parts.length > 1) for (const part of parts) part.dispose();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

// The octagonal shafts and roofs have a flat face towards the entrance.
function drum(x: number, z: number, base: number, top: number, r: number, upper = r, sides = 8) {
  return new THREE.CylinderGeometry(upper, r, top - base, sides, 1, false, -Math.PI / sides)
    .translate(x, (base + top) / 2, z);
}

export function buildSummitCitadel() {
  const root = new THREE.Group();
  root.name = 'summit-tide-observatory';
  const stone: Parts = [], bronze: Parts = [], windows: Parts = [], warm:Parts=[], cool:Parts=[];
  const tiles = new MasonryBatch();
  stone.push(drum(0, 0, 0, 1.24, 13.8, 13.55, 16), drum(0, 0, 1.2, 1.49, 13.25, 13.25, 16));
  for (let step = 0; step < 3; step++) {
    tiles.box(0, 0.74 + step * 0.1, 13.89 - step * 0.53, 6.6 - step * 0.32, 1.1, 0.57, 0, '#af9b85');
  }

  // A through gate with a springing ledge under the first wedge on each jamb.
  const archStone = createCutStone('#d9c4a0', 'arch');
  const arch = pointedArch(2.5, 0.8, 1.38, archStone).geometry;
  assemble(root, 'twin-gate-orders', [arch.clone().translate(0, 6, -5.38), arch.translate(0, 6, 5.38)], archStone);
  for (const side of [-1, 1]) {
    // Two side chapels branch off the main passage. A structural pier
    // carries the central drum, leaving room on either side for the player.
    const x=side*2.50;
    tiles.box(x,1.68,0,1.24,.4,1.25,0,'#8d7765');
    stone.push(drum(x,0,1.85,7.13,.54,.42));
    tiles.box(x,7.24,0,1.15,.27,1.15,0,'#dcc5a2');
    tiles.box(x,8.35,0,.93,2.01,10.33,0,'#bfa990');
    for(const sign of [-1,1]) {
      tiles.wall(5.77*side,1.4,5.45*sign,6.73,8.15,1.24,0,'#beae94');
      tiles.wall(8.71*side,1.4,3.31*sign,3.7,8.15,.78,Math.PI/2,'#bfb498');
      tiles.box(8.71*side,5.08,1.44*sign,.98,5.24,.2,0,'#e1c593');
      tiles.box(8.69*side,5.08,.52*sign,.28,5.24,.08,0,'#705541');
    }
    tiles.wall(8.71*side,1.4,0,3,1.15,.78,Math.PI/2,'#a09088');
    tiles.wall(8.71*side,7.67,0,3,1.88,.78,Math.PI/2,'#b3a48a');
    tiles.pane(8.71*side,5.10,0,2.91,5.18,.11,Math.PI/2,side<0?'#85ccec':'#ffc76f');
    tiles.inlay(5.2*side,1.50,0,5.27,.029,6.45,0,'#556679');
    tiles.inlay(5.2*side,1.52,0,2.93,.012,2.93,Math.PI/4,'#b79856');
    tiles.inlay(5.2*side,1.534,0,2.56,.015,2.56,Math.PI/4,'#3b5372');
    // These are two matching instruments fed from opposite windows. The
    // shadow line on the gilt face is reflected in the cool chapel.
    const u=SUN_DIAL.x*side, v=SUN_DIAL.z;
    stone.push(drum(u,v,1.45,1.68,SUN_DIAL.radius,.81,12),
      drum(u,v,1.66,2.29,.58,.47,12),drum(u,v,2.29,2.42,.72,.77,12));
    bronze.push(drum(u,v,1.68,1.76,.66,.62,12),drum(u,v,2.4,2.47,.77,.73,12),
      drum(u,v,2.45,2.59,.24,.19),drum(u,v,3.78,3.88,.14,.07),
      new THREE.TorusGeometry(.70,.044,6,36).translate(u,3.13,v),
      new THREE.TorusGeometry(.59,.021,5,32).rotateY(side*.67).translate(u,3.13,v));
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      bronze.push(new THREE.BoxGeometry(.035,i%3?.079:.15,.07).rotateZ(a)
        .translate(u-.65*Math.sin(a),3.13+.65*Math.cos(a),v+.041));
    }
    // A half rose, its vertical reeds echoing the twin lanterns overhead.
    for(let i=-3;i<=3;i++){
      const rise=1.35+Math.sqrt(9-i*i)*.53;
      tiles.box(u+i*.47,3.02+rise*.5,-4.79,.47,rise+.19,.15,0,'#705338');
      tiles.pane(u+i*.47,3.02+rise*.5,-4.68,.36,rise,.095,0,side<0?'#72bddb':'#ffd18a');
    }
    tiles.box(u,2.91,-4.64,3.7,.26,.52,0,'#e3bf8a');
    const facet = new THREE.OctahedronGeometry(.365).scale(.95,1.47,.95).rotateY(.38).translate(u,3.13,v);
    if(side<0)cool.push(facet);else warm.push(facet);
    for(let i=-2;i<=2;i++)tiles.box(side*5.5,9.13,i*1.95,6.61,.42,.23,0,'#83705b');
    for (const end of [-1, 1]) {
      const x = 2.5 * side, z = 5.4 * end;
      tiles.box(x, 3.63, z, 0.88, 4.42, 1.37, 0, '#c6b099');
      tiles.box(x, 5.84, z, 1.26, 0.32, 1.64, 0, '#ebd4af');
      tiles.box(x, 1.94, z, 1.32, 0.94, 1.65, 0, '#91827e');
    }
  }
  stone.push(new THREE.BoxGeometry(18.73, 0.76, 11.84).translate(0, 9.86, 0));

  function lantern(x: number, z: number, base: number, top: number, radius: number) {
    stone.push(drum(x, z, base, top, radius),
      drum(x, z, base - 0.06, base + 1.5, radius + 0.58, radius + 0.22),
      drum(x, z, top - 0.86, top - 0.18, radius - 0.02, radius + 0.47));
    bronze.push(drum(x, z, top - 0.2, top + 0.04, radius + 0.5),
      drum(x, z, top - 5.05, top - 4.84, radius + 0.17));
    const wall = radius * Math.cos(turn / 2);
    for (let i = 0; i < 8; i++) {
      const a = i * turn;
      const face = (w: number, h: number, d: number, offset: number) =>
        new THREE.BoxGeometry(w, h, d).rotateY(a)
          .translate(x + Math.sin(a) * (wall + offset), top - 2.97, z + Math.cos(a) * (wall + offset));
      bronze.push(face(0.93, 3.39, 0.22, 0.04), face(0.09, 3.18, 0.1, 0.23));
      windows.push(face(0.69, 3.04, 0.08, 0.17));
      const corner = a + turn / 2;
      tiles.box(x + radius * Math.sin(corner), (base + top - 0.59) / 2, z + radius * Math.cos(corner),
        0.46, top - base - 0.65, 0.53, corner, '#dbbf98');
    }
  }
  for (const x of [-7.4, 7.4]) for (const z of [-6.6, 6.6]) {
    const eave = z > 0 ? 13.7 : 16.8;
    lantern(x, z, 1.46, eave, 2.35);
    tiles.roof(x, eave, z, 3.16, 5.25, '#395771');
    bronze.push(drum(x, z, eave + 5, eave + 6.31, 0.22, 0.04, 6));
  }

  // The two tide rings meet at the bearing above and below the hanging prism.
  lantern(0, 0, 10.15, 20.34, 5.14);
  stone.push(drum(0, 0, 20.36, 20.89, 5.33, 4.42), drum(0, 0, 27.4, 28.12, 3.84, 4.35));
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * turn;
    const x = 3.54 * Math.sin(a), z = 3.54 * Math.cos(a);
    stone.push(drum(x, z, 20.82, 27.48, 0.33, 0.25, 6));
    bronze.push(drum(x, z, 20.87, 21.29, 0.52, 0.43, 6), drum(x, z, 27, 27.45, 0.4, 0.54, 6));
  }
  for (const angle of [-0.27, 1.3]) {
    bronze.push(new THREE.TorusGeometry(2.92, 0.105, 5, 24).rotateY(angle).translate(0, 24.14, 0));
  }
  bronze.push(drum(0, 0, 20.84, 21.59, 0.68, 0.38), drum(0, 0, 26.69, 27.52, 0.38, 0.68),
    drum(0, 0, 35.77, 38, 0.36, 0.02));
  const prism = new THREE.OctahedronGeometry(1).scale(1.14, 2.76, 1.14).translate(0, 24.14, 0);
  tiles.roof(0, 28.06, 0, 4.72, 8.06, '#304b70');
  tiles.build(root, createPieceMaterial(), true);
  assemble(root, 'limestone-towers', stone, createCutStone('#c6b397', 'wall'));
  assemble(root, 'tide-rings-and-mullions', bronze, relicPaint('bronze', '#c18a4b'));
  assemble(root, 'lantern-panes', windows, relicPaint('enamel', '#f6d593', '#f2a55b', 0.48));
  assemble(root, 'sun-prism', warm, relicPaint('lens','#ffac38','#ffd273',.59));
  assemble(root, 'tide-prism', [...cool,prism], relicPaint('crystal', '#36b8c0', '#40dacf', 0.38));
  return root;
}

type Height = (x: number, z: number) => number;
const TAU = 2 * Math.PI;

// The steps and their living verge still share one indexed draw. Positive
// kinds use the stone shader. Leaves carry (species, cross section, blade fraction,
// flexible length) so their roots and all of the walking surface stay put.
function groveMaterial() {
  const varyings = 'varying vec3 vWorld,vRootN,vTint; varying vec4 vHerb;';
  return shadowed(painterlyAir(), {
    key: 'elder-verge', side: THREE.DoubleSide,
    vertexPars: WIND_FIELD + varyings + 'attribute vec3 tint; attribute vec4 kind;',
    vertex: /* glsl */ `
      #include <begin_vertex>
      vTint = tint;
      vHerb = kind;
      vRootN = inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      if (kind.x < 0. && kind.w > 0.) {
        vec2 site = (modelMatrix*vec4(position,1.)).xz;
        float phase = windPhase(windField(site));
        float sway = .082+.045*sin(5.05*phase)+.017*sin(10.7*phase+position.y);
        transformed.xz += uWind.xy*(uWind.z*uHighland*sway*kind.w);
      }
      vWorld = (modelMatrix*vec4(transformed,1.)).xyz;`,
    fragmentPars: SOLID_LIGHT + varyings,
    fragment: /* glsl */ `
      vec3 face=paintedFaceNormal(vWorld,vRootN);
      float reach=sunReach();
      vec3 col;
      if (vHerb.x>0.) {
        col=paintedSolidLight(vWorld,vWorld,vRootN,face,vTint,vHerb,uFrost,0.,reach);
      } else {
        vec3 n=normalize(vRootN);
        n=normalize(vec3(n.x,.63+.52*abs(n.y),n.z));
        float midrib=1.-smoothstep(.03,.24,abs(vHerb.y));
        float fold=1.+.093*midrib+.076*vHerb.y;
        vec3 pigment=vTint*fold;
        pigment=mix(pigment,vec3(.78,.89,.97),uFrost*smoothstep(.36,.95,n.y)*.83);
        float sun=smoothstep(-.41,.79,dot(n,uSun))*reach;
        float through=max(0.,dot(normalize(vWorld-cameraPosition),uSun));
        col=lit(pigment,sun,.63+.23*n.y);
        col+=pigment*cloudSun()*vec3(.41,.31,.12)*through*through*reach*vHerb.z;
        col+=pigment*(lampsOnFace(vWorld,n)+stormLight(vWorld,n));
      }
      gl_FragColor=vec4(air(col,vWorld),1.);`,
  });
}

// A few hand-laid footholds skirt the trunk. Leave most of the original slope
// exposed, with a ragged border of packed earth and little broken chips.
function groveWalk(soil: Height, phase: number, scale: number) {
  const positions: number[] = [], tints: number[] = [], kinds: number[] = [], faces: number[] = [];
  const stone = ['#b6ae95','#aca995','#a6ab97','#c6b595','#9d9e94'].map(c => new THREE.Color(c));
  const earth = new THREE.Color('#996c4c'), moss = new THREE.Color('#697c3d');
  const ink = new THREE.Color(), edge = new THREE.Color();
  let state = phase ? 9047 : 7627;
  const random = () => (state = Math.imul(1664525, state) + 1013904223 >>> 0) / 4294967296;
  const vertex = (x: number, y: number, z: number, color: THREE.Color, seed: number, growth: number) => {
    const i = positions.length / 3;
    positions.push(x, y, z);
    tints.push(color.r, color.g, color.b);
    kinds.push(1, 1.82, seed, growth);
    return i;
  };
  // Each ring samples the visible triangle grid. Its foot is buried even on
  // the western downslope. Only the top two centimetres turn into a chamfer.
  function settle(x: number, z: number, rx: number, rz: number, yaw: number, style: 'earth'|'stone'|'chip'|'moss'|'bank') {
    const flag = style === 'stone', dirt = style === 'earth';
    const n = flag ? 14 : dirt ? 12 : 6;
    const seed = random() * TAU, c = Math.cos(yaw), s = Math.sin(yaw);
    const high = flag ? .049 + random() * .017 : dirt ? .011 : .015 + rx * .24;
    const growth = dirt || style === 'bank' ? .53 : style === 'moss' ? .54+.36*random() : .17+random()*.24;
    const pigment = dirt || style === 'bank' ? earth : stone[Math.floor(random() * stone.length)];
    const base = positions.length / 3;
    for (let i = 0; i < n; i++) {
      const a = (i + .16 * random()) * TAU / n;
      const r = 1 + .09 * Math.sin(3*a+seed) + (dirt ? .19 : .06) * Math.sin(5*a-seed);
      const u = rx * r * Math.sin(a), v = rz * r * Math.cos(a);
      const dx = c*u - s*v, dz = s*u + c*v;
      const damp = .5 + .5 * Math.sin(a+seed);
      edge.copy(pigment).lerp(moss,(dirt ? .72 : .37)*damp).multiplyScalar(.83+.24*damp);
      const add = (f: number, h: number, color: THREE.Color) =>
        vertex(x+dx*f, soil(x+dx*f,z+dz*f)+h, z+dz*f, color, seed, growth);
      add(1, dirt ? -.021 : -.041, ink.copy(edge).multiplyScalar(.58));
      if (flag) {
        add(.985, high-.032, ink.copy(edge).multiplyScalar(.76));
        add(.924, high-.009, ink.copy(edge).multiplyScalar(1.15));
      }
      add(dirt ? .75 : flag ? .82 : .58, high-.004*random(), ink.copy(pigment).lerp(edge,dirt ? .92 : .34));
    }
    const centre = vertex(x, soil(x,z)+high, z, pigment, seed, growth);
    const levels = flag ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const a = base+i*levels, b = base+((i+1)%n)*levels;
      for (let j = 0; j < levels-1; j++)
        faces.push(a+j,b+j,b+j+1, a+j,b+j+1,a+j+1);
      faces.push(a+levels-1,b+levels-1,centre);
    }
  }

  const walk = [
    [-5.36,-4.69],[-4.47,-4.5],[-3.58,-4.46],[-3.02,-3.74],[-2.88,-2.9],[-2.1,-2.49],
    [-1.27,-2.88],[-.39,-3.19],[.54,-3.1],[1.34,-2.72],[2.12,-2.2],[2.81,-1.53],
    [3.23,-.78],[3.42,.12],[3.86,.9],[4.62,1.47],[5.53,1.58],
  ];
  for (const [x,z] of walk) {
    const angle = random()*TAU;
    settle(x,z,.68,.61,angle,'earth');
    settle(x,z,.396+.041*random(),.335+.063*random(),angle,'stone');
    for (let j=0;j<6;j++) {
      const a = angle + random()*TAU, r = .405 + .22*random(), size = .025 + .047*random();
      settle(x+r*Math.sin(a),z+r*Math.cos(a),size,size*.71,a,'chip');
    }
  }

  const walkCount = faces.length;
  // The collision prefix ends here. A distance to the whole tread line,
  // including the gaps between stones, keeps the planted fringe out of it.
  function clearance(x: number, z: number) {
    let near = Infinity;
    for (let i=1; i<walk.length; i++) {
      const a=walk[i-1], b=walk[i], dx=b[0]-a[0], dz=b[1]-a[1];
      const t=THREE.MathUtils.clamp(((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz),0,1);
      near=Math.min(near,(x-a[0]-dx*t)**2+(z-a[1]-dz*t)**2);
    }
    return Math.sqrt(near);
  }
  const smooth=THREE.MathUtils.smoothstep;
  const metre=1/scale;
  const leafBase=new THREE.Color('#384e34'), lime=new THREE.Color('#b8c862');
  const sage=new THREE.Color('#547e49'), olive=new THREE.Color('#849c49');
  const copper=new THREE.Color('#ad6534'), honey=new THREE.Color('#daad53');
  const petal=['#ffe09b','#eab55e','#b5a1dd'].map(c=>new THREE.Color(c));
  const pale=new THREE.Color('#fff3c3');
  const green=new THREE.Color(), light=new THREE.Color();
  const herb=(x:number,y:number,z:number,c:THREE.Color,kind:number,u:number,t:number,bend:number)=>{
    const i=positions.length/3;
    positions.push(x,y,z);
    tints.push(c.r,c.g,c.b);
    kinds.push(kind,u,t,bend);
    return i;
  };

  // Each blade narrows over a bowed spine. The longest blade in the fan
  // folds over a second shoulder, pale on the lip and dark in the sheath.
  function blade(x:number,y:number,z:number,h:number,a:number,long:boolean) {
    const dx=Math.sin(a),dz=Math.cos(a);
    const width=h*(.057+.072*random()), reach=h*(.39+.65*random());
    const sweep=h*(random()-.5)*.46, curl=.08+.27*random();
    light.copy(green).lerp(lime,.28+.62*random());
    const grade=soil(x+dx*reach,z+dz*reach)-y;
    const rise=Math.max(.104*metre,.087*metre+.74*h*(1-curl));
    const point=(t:number,u:number,span:number,c:THREE.Color)=>{
      const across=u*width*span+sweep*t*(1-t);
      const over=reach*t*(.23+.77*t);
      const arc=.52*(1-t)+curl*(1-t*t*t);
      const lift=t*(rise+h*arc)+grade*t*(.23+.77*t);
      return herb(x+dx*over+dz*across,y+lift-.013*(1-t),z+dz*over-dx*across,
        c,-1,u,t,h*t*t);
    };
    let l=point(0,-1,.45,leafBase),r=point(0,1,.45,leafBase);
    const bend=(t:number,w:number,c:THREE.Color)=>{
      const left=point(t,-1,w,c),right=point(t,1,w,c);
      faces.push(l,left,right,l,right,r);
      l=left; r=right;
    };
    bend(long ? .39 : .54,1,green);
    if(long)bend(.76,.63,ink.copy(green).lerp(light,.52));
    faces.push(l,point(1,0,0,light),r);
  }

  // Cupped round leaves at the feet of the grass. Fallen ones curl just
  // above the actual terrain at each edge, including on the steep west bank.
  function oval(x:number,z:number,length:number,a:number,fallen:boolean) {
    const y=soil(x,z),dx=Math.sin(a),dz=Math.cos(a);
    const width=length*(.27+.18*random()), lift=length*(.62+.43*random());
    const twist=(random()-.5)*width;
    if(fallen)green.copy(copper).lerp(honey,random()*.77);
    else green.copy(sage).lerp(olive,.64*random());
    light.copy(green).lerp(fallen?honey:lime,.23+.41*random());
    const point=(t:number,u:number,w:number)=>{
      const px=x+dx*t*length+dz*w*width*u,pz=z+dz*t*length-dx*w*width*u;
      const crown=t*(1-t)*.36*length,fold=w*(twist*u+.26*width);
      const h=fallen?soil(px,pz)-.002+.31*crown+.45*Math.abs(fold)+.084*length*t**5:
        y-.012*(1-t)+lift*t*(1.78-1.05*t)+fold;
      ink.copy(green).lerp(light,t).multiplyScalar((.66+.39*t)*(1+.08*u));
      return herb(px,h,pz,ink,fallen?-4:-2,u,t,fallen?0:lift*t*.71);
    };
    const base=point(0,0,0),l=point(.31,-1,.79),r=point(.31,1,.79);
    const m=point(.69,-1,1),n=point(.69,1,1);
    const u=point(.91,-1,.61),v=point(.91,1,.61),end=point(1,0,0);
    faces.push(base,l,r,l,m,n,l,n,r,m,u,v,m,v,n,u,end,v);
  }

  function bud(x:number,z:number,h:number,a:number) {
    const y=soil(x,z),u=.035*metre*Math.sin(a),v=.035*metre*Math.cos(a);
    const radius=metre*(.015+.009*random()), c=petal[Math.floor(random()*petal.length)];
    const base=herb(x,y-.012,z,leafBase,-3,0,0,0);
    const neck=herb(x+u,y+h,z+v,olive,-3,0,.8,h);
    const crown=herb(x+u,y+h+1.31*radius,z+v,pale,-3,0,1,h);
    for(let i=0;i<5;i++){
      const b=a+i*TAU/5;
      const at=herb(x+u+radius*Math.sin(b),y+h+radius*(.69+.18*Math.sin(3*b)),
        z+v+radius*Math.cos(b),c,-3,0,.91,h);
      const next=crown+1+(i+1)%5;
      faces.push(neck,next,at,crown,at,next);
    }
    const side=herb(x+v*.22,y-.012,z-u*.22,sage,-3,1,0,0);
    const crownSide=herb(x+u+v*.15,y+h,z+v-u*.15,olive,-3,1,.8,h);
    faces.push(base,neck,side,side,neck,crownSide);
  }

  // Nested patches leave gaps of different sizes. Low plants and litter
  // gather near the bark, while longer blades mingle with the outer meadow.
  for(let j=0;j<96;j++){
    const a=random()*TAU, centre=1.65+7.76*Math.sqrt(random());
    const r=centre+.67*smooth(centre,7.89,9.4);
    let x=r*Math.sin(a),z=r*Math.cos(a);
    if(j%4===0) {
      const k=1+Math.floor(random()*(walk.length-1));
      const p=walk[k-1],q=walk[k],t=random(),off=(random()<.5?-1:1)*(.92+.78*random());
      x=p[0]+(q[0]-p[0])*t+(q[1]-p[1])*off;
      z=p[1]+(q[1]-p[1])*t-(q[0]-p[0])*off;
    }
    const radius=.34+.84*random(), hue=random(), strength=.65+.35*random();
    const count=3+Math.floor(4*random());
    for(let k=0;k<count;k++){
      const heading=random()*TAU,rho=radius*Math.sqrt(random());
      const px=x+rho*Math.sin(heading),pz=z+.62*rho*Math.cos(heading);
      const d=Math.hypot(px,pz),gap=clearance(px,pz);
      if(d<1.68||gap<.67)continue;
      const y=soil(px,pz),height=.118+.144*smooth(d,1.7,8.7)*strength;
      const size=height*metre*(.68+.32*smooth(gap,.68,1.54));
      green.copy(sage).lerp(olive,.71*hue+.29*random());
      const shoots=2+Math.floor(4*random());
      for(let i=0;i<shoots;i++){
        const yaw=a+(i+.52*random())*TAU/shoots;
        blade(px, y, pz, size*(i===0 ? 1 : .58+.4*random()),yaw,i===0);
      }
      if(k===0&&j%3===0){
        for(let i=0;i<3;i++)oval(px,pz,metre*(.084+.063*random()),a+i*2.12,false);
        if(j%9!==0)bud(px,pz,metre*(.108+.096*random()),a);
      }
    }
  }
  for(let i=0;i<97;i++){
    const a=TAU*random(),r=1.43+(i<46?2.8:6.72)*random();
    const x=r*Math.sin(a),z=r*Math.cos(a);
    if(clearance(x,z)<.68)continue;
    if(i%2)oval(x,z,(.079+.082*random())*metre,a+random()*3,true);
    else {
      const size=metre*(i<46 ? .084+.077*random() : .026+.043*random());
      settle(x,z,size,size*(.48+.42*random()),a+random(),'moss');
    }
  }
  // Soil caught against the buttresses forms short, broken lips. Keep
  // their skirts buried in the terrain instead of drawing a circular cap.
  for(let i=0;i<11;i++){
    const a=phase+TAU*i/11+.13*Math.sin(4.3*i);
    for(const side of [-1,1]){
      const angle=a+side*(.12+.14*random()), r=1.62+.55*random();
      const x=Math.sin(angle)*r,z=Math.cos(angle)*r;
      if(clearance(x,z)>.63)settle(x,z,(.11+.038*random())*metre,
        (.075+.046*random())*metre,-angle,'bank');
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(tints,3));
  g.setAttribute('kind', new THREE.Float32BufferAttribute(kinds,4));
  g.setIndex(faces);
  g.computeVertexNormals();
  g.userData.walkCount = walkCount;
  return g;
}

// The dirt stain follows the same sloping ground as the soles. Moist
// pockets favour moss on upward bark, leaving the ridges warm and legible.
function stainFoot(g:THREE.BufferGeometry,soil:Height) {
  const {position,tint,normal}=g.attributes;
  const stain=new THREE.Color('#563925'), lichen=new THREE.Color('#66763a');
  const pigment=new THREE.Color();
  for(let i=0;i<position.count;i++){
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    if(y>1.9)continue;
    const damp=1-THREE.MathUtils.smoothstep(y-soil(x,z),.013,.76);
    const shade=.5+.24*Math.sin(4.3*x+2.4*z)+.26*Math.sin(2.6*z-1.3*x);
    pigment.setRGB(tint.getX(i),tint.getY(i),tint.getZ(i)).lerp(stain,damp*(.36+.34*shade));
    pigment.lerp(lichen,damp*shade*(.19+.52*Math.max(0,normal.getY(i))));
    tint.setXYZ(i,pigment.r,pigment.g,pigment.b);
  }
}

export function buildMeadowElder(cx:number, cy:number, cz:number, scale:number, ground:Height, surface:GroveSurface) {
  const root = new THREE.Group();
  root.name = 'meadow-elder';
  const soil = (x:number,z:number) => (ground(cx+x*scale,cz+z*scale)-cy)/scale;
  const phase = cx < 0 ? 0 : .57;
  const floor = groveWalk(soil,phase,scale);
  surface.add(floor,cx,cy,cz,scale,floor.userData.walkCount);
  assemble(root,'grove-handstones',[floor],groveMaterial());

  const radial = (a:number,r:number,y:number) => new THREE.Vector3(r*Math.sin(a),y,r*Math.cos(a));
  const roots = new Branches(new THREE.Color('#745035'));
  for (let i=0; i<11; i++) {
    const a = phase + TAU*i/11 + .13*Math.sin(i*4.3);
    const knot = (r:number,bend:number,h:number) => {
      const p = radial(a+bend,r,h);
      p.y += soil(p.x,p.z);
      return p;
    };
    roots.limb([knot(.51,-.19,.93),knot(1.42,-.09,.132),knot(2.1,.06,-.18),
      knot(2.91,.014,-.101),knot(3.97+.43*Math.cos(3*i),.15,-.122)],.485,.033,12,8,.095);
  }
  const anchor = roots.build(), rootCount = anchor.index!.count;
  stainFoot(anchor,soil);
  surface.add(anchor,cx,cy,cz,scale,rootCount);

  const tips = [new THREE.Vector3(-.23,11.78,.16)];
  const wood = new Branches(new THREE.Color('#845a3d'));
  const trunk = wood.limb([new THREE.Vector3(0,-.23,0),new THREE.Vector3(-.46,3.46,.37),
    new THREE.Vector3(.57,6.25,-.21),new THREE.Vector3(.19,9.1,.51),tips[0]],1.18,.22,21,17,.31);
  for (let i=0; i<8; i++) {
    const a = phase + i*turn + .095*Math.sin(i*7.2);
    const outer = i%2 === 0;
    const end = radial(a,outer ? 6.78 : 5.51,10.79+.89*Math.sin(2.25*i+phase));
    const limb = wood.limb([trunk.getPointAt(outer ? .33 : .48),
      radial(a-.24,2.23,outer ? 6.35 : 7.92), radial(a+.1,4.16,8.38+.35*Math.cos(i)),
      radial(a-.04,outer ? 6.19 : 5.02,end.y-1.42),end],.61,.085,11,9);
    tips.push(end);
    if (outer) {
      const fork = radial(a+.23,3.46,12.48+.46*Math.cos(i));
      wood.limb([limb.getPointAt(.43),radial(a+.19,3.22,9.47),fork],.37,.08,7,7);
      tips.push(fork);
    }
  }
  const timber=wood.build();
  stainFoot(timber,soil);
  const bole = assemble(root,'elder-boughs',[anchor,timber],barkMaterial());
  bole.geometry.userData.walkCount = rootCount;
  bole.castShadow = true;

  const crown = broadleafCrown(tips,true);
  const canopy = new THREE.Mesh(crown,createCrownMaterial('#ffffff',true));
  canopy.name = 'native-canopy';
  canopy.castShadow = canopy.receiveShadow = true;
  const depth = createCrownDepthMaterial();
  canopy.customDepthMaterial = depth;
  crown.addEventListener('dispose', () => depth.dispose());
  root.add(canopy);
  return root;
}

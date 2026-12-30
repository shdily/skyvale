import * as THREE from 'three';
import { Surface, type P, gold, honey, loop, tau } from './pinkStalls';

const { sin, cos, PI } = Math;
const sides = [-1, 1];
const ivy = 0x25625b, laurel = 0x398367, mint = 0x85c88c, bronze = 0x9d5347;
// Colours at the throat, the rolled edge of a petal and the smaller companion flowers.
const bouquets = [
  [0xbb245b, 0xff7894, 0xffdfa8],
  [0xf18c65, 0xffdfaa, 0xfff7da],
  [0x9f488d, 0xf2a8df, 0xa7afff],
  [0x5144a5, 0xa197fb, 0xffc5dc],
  [0xe85c84, 0xffb8ca, 0xfff3da],
  [0x405eb6, 0x83bbff, 0xebdaff],
];

// In a mounting frame +Z points into the air, along the normal of the wall.
type Frame = { (x: number, y: number, z: number): P; scale: number };
function mount(x: number, y: number, z: number, yaw: number, scale = 1): Frame {
  const u = cos(yaw) * scale, v = sin(yaw) * scale;
  const point = (a: number, b: number, d: number): P =>
    [x + a * u + d * v, y + b * scale, z - a * v + d * u];
  return Object.assign(point,{scale});
}

class Flowers extends Surface {
  constructor(private readonly compact: boolean) { super(compact ? 22528 : 30720); }

  private sprig(f: Frame, [x,y,z]: P, span: number, lift: number) {
    const base = f(x,y,z), tip = f(x+span,y+lift,z+.17*Math.abs(span));
    const mid = f(x+.47*span,y+.47*lift,z+.33*Math.abs(span));
    for (const s of sides) {
      const wing = f(x+.43*span-s*.23*lift,y+.43*lift+s*.23*span,z+.06*Math.abs(span));
      this.face(s<0 ? laurel : mint, base, wing, tip, mid);
    }
  }

  // Cupped damask roses, open star lilies and little four-lobed florets.
  // Turn their axes as well as the individual petals, so they read in profile.
  private bloom(f: Frame, [x,y,z]: P, r: number, dye: number, turn: number, kind: 'rose'|'lily'|'floret') {
    const [heart, rim, light] = bouquets[dye % bouquets.length];
    const tilt = .48*sin(turn*3), lean = .37*cos(turn*2);
    const pos = (u: number, v: number, d: number) =>
      f(x+r*(u+tilt*d), y+r*(v+lean*d), z+r*(d-tilt*u-lean*v));
    const rose = kind==='rose', lily = kind==='lily';
    const origin = pos(0,0,0), top = pos(0,0,rose ? .76 : .41);
    for (let layer=0; layer<=(rose ? 1 : 0); layer++) {
      const count = rose ? (layer ? 4 : 6) : lily ? 6 : 4;
      for (let i=0; i<count; i++) {
        const a = turn+tau*i/count+.53*layer, c = cos(a), s = sin(a);
        const petal = (u: number, v: number, d: number) => pos(c*u-s*v, s*u+c*v, d);
        const radius = layer ? .53 : 1, h = layer ? .74 : .36;
        const w = radius*(lily ? .26 : layer ? .5 : .41);
        const left = petal(.61*radius,-w,h*.78), right = petal(.6*radius,w,h);
        const tip = petal(radius,.19*w,h-(lily ? .31 : .12));
        const colour = lily ? light : i%2 ? rim : heart;
        if (rose) {
          const fold = petal(.52*radius,0,h*.56);
          this.face(colour,origin,left,fold,right);
          this.face(layer ? rim : i%2 ? light : rim,left,tip,right,fold);
        } else {
          this.face(colour,origin,left,tip,right);
        }
        if (!layer) {
          const a1 = a+tau/count;
          this.face(i%2 ? honey : 0xffb347, top, pos(.23*c,.23*s,.05), pos(.23*cos(a1),.23*sin(a1),.05));
        }
      }
    }
  }

  // A raceme has a single sinuous spine. Alternate folded leaves and bells
  // narrow towards a pointed bud rather than ending in a horizontal strip.
  fall(f: Frame, [x,y,z]: P, length: number, width: number, dye: number, hand: number) {
    const n = this.compact ? 4 : 6;
    const spine: P[] = [];
    for (let i=0; i<=n; i++) {
      const t=i/n, u=x+width*hand*(.45*t+.19*sin(6*t)), v=y-length*t;
      const d=z+width*(.34*sin(t*PI)+.12*t);
      const node=f(u,v,d);
      spine.push(node);
      if (i===0) continue;
      const w=width*(1.12-.62*t), side=i%2 ? hand : -hand;
      this.sprig(f,[u,v,d],w*side,-.27*w);
      if (i===n) {
        const size=w*f.scale;
        this.turn(0xff98ac,...node,[[0,-.8*size],[.34*size,-.38*size,0xffcbd4],[0,0,laurel]],5);
      } else if (i%2) {
        this.bloom(f,[u,v,d],w*.59,dye+i-1,i+.2*hand,'floret');
      } else {
        // Open, scalloped bells with a protruding stamen, visible from below.
        const tint=bouquets[dye%bouquets.length][2];
        const lip=(a: number, r: number, h: number) =>
          f(u+w*(r*sin(a)+.18*side),v-h*w,d+w*(r*cos(a)+.16));
        for (let j=0; j<5; j++) {
          const a=j*tau/5;
          this.face(tint,node,lip(a,.39,.59),lip(a+PI/5,.49,.76),lip(a+tau/5,.39,.59));
        }
        this.face(honey,node,lip(-1,.13,.72),lip(0,.04,.94),lip(1,.13,.72));
      }
    }
    this.cord(ivy,spine,width*f.scale*.085,3);
  }

  // Wrought wall hook and fluted champagne cup. The back of the hook is
  // always the architectural attachment point, independent of cup size.
  basket(f: Frame, dye: number, drop: number, hand: number) {
    const [x,y,z]=f(0,0,.43);
    const r=f.scale;
    this.cord(gold,[f(0,0,-.02),f(0,0,.16),f(0,-.38,.33),f(0,-.38,.43)],.046*r,4);
    this.turn(bronze,x,y,z,[
      [0,-.44*r],[.19*r,-.37*r,gold],[.32*r,-.18*r],[.35*r,-.075*r,honey],
      [.35*r,-.023*r,gold],[0,0,ivy],
    ],this.compact ? 7 : 8);
    for (const side of sides) {
      this.cord(gold,[f(0,.01,0),f(.3*side,.16,.23),f(.33*side,-.065,.43)],.023*r,3);
    }
    const n=this.compact ? 2 : 3;
    for (let i=-n; i<=n; i++) {
      const t=i/n, u=.75*t, v=.31-.22*t*t+.056*sin(i*2+hand), d=.61+.13*cos(i*2);
      const p: P = [u,v,d];
      this.cord(ivy,[[x,y,z],f(.41*u,.12,.5),f(...p)],.029*r,3);
      this.sprig(f,p,t<=0 ? -.29 : .29,.24+.12*sin(i));
      this.bloom(f,p,i===0 ? .31 : i%2 ? .212 : .169,
        i===0 ? dye : dye+(i<0 ? 1 : 2),i*1.78+dye, i===0 ? 'rose' : i%2 ? 'lily' : 'floret');
    }
    this.fall(f,[hand*.16,-.045,.68],drop,.238,dye,hand);
    if (drop>1.2) this.fall(f,[-hand*.16,-.045,.68],drop*.57,.186,dye+1,-hand);
  }

  // A suspended, scalloped vine. Both end nodes coincide with a post or rail.
  festoon(f: Frame, path: P[], size: number, dye: number) {
    this.cord(ivy,path.map(p=>f(...p)),.136*size,4);
    for (let i=1; i<path.length-1; i++) {
      const p=path[i], k=i%2 ? 1 : -1;
      this.sprig(f,p,size*k,size*(i%3 ? .85 : -.82));
      if (this.compact && i%4===1) continue;
      this.bloom(f,p,size*(.78+.23*cos(i*2)),dye+(i%3),.71*i+dye,
        i%5===0 ? 'rose' : i%2 ? 'floret' : 'lily');
    }
  }

  wreath(f: Frame, dye: number) {
    const count=this.compact ? 20 : 28;
    const ring=loop(count,a=>[.56*sin(a),-.56+.56*cos(a),.02*sin(2*a)]);
    this.cord(gold,ring.map(p=>f(...p)),.032,5,true);
    for (let i=0; i<count; i++) {
      const p=ring[i];
      if (i<count*.25 || i>count*.77) continue;
      this.sprig(f,p,.21*sin(i*2.1),-.17);
      this.bloom(f,p,i%3 ? .118 : .169,dye+i%3,i*.83,i%3 ? 'floret' : 'rose');
    }
    this.cord(honey,[f(0,0,0),f(0,-.49,0)],.011,3);
    this.bead(0xffaeaa,...f(0,-.56,0),.082,.146);
    this.fall(f,ring[count/2],.51,.155,dye,1);
  }
}

function hallSide(m: Flowers, side: number) {
  // Gold collar at 9.12m (8.14 * 1.12) on all 6 expanded colonnade pillars per side (x = ±14.65).
  const yaw=-side*PI/2;
  const colZ=[-35,-21.6667,-8.3333,5,18.3333,31.6667];
  const x=side*14.65, y=9.12;
  const f=mount(x,y,0,yaw);
  for (let i=0; i<colZ.length; i++) {
    const z=colZ[i];
    m.basket(mount(x,y,z,yaw,1.06),[1,3,4,5,0,1][i],i%2 ? 1.52 : 1.92,side);
    if (i===colZ.length-1) break;
    const span=colZ[i+1]-z;
    const path: P[]=Array.from({length:29},(_,j)=>{
      const t=j/28, bend=sin(PI*t);
      return [side*(z+span*t),-(i%2 ? .95 : .58)*bend,.26*bend];
    });
    const dye=i%2 ? 3 : 0;
    m.festoon(f,path,.225,dye);
    const [u,v,d]=path[14];
    if (i%2===0) m.wreath(mount(side*(14.65-d),y+v,side*u,yaw),dye);
    else {
      for (const j of [9,14,19]) m.fall(f,path[j],j===14 ? 1.24 : .78,.21,dye+j%2,side);
    }
  }
}

// The gate towers are dodecagons. The lanterns and stone sills were authored
// tangent to those facets before the palace's nonuniform stage scale.
function gate(m: Flowers) {
  for (const s of sides) for (const face of sides) {
    const yaw=face>0 ? 0 : PI;
    const wall=(x: number,y: number,d: number,scale=1)=>
      mount(s*x*1.25,y*1.13,52+face*d,yaw,scale);
    const dye=s===face ? 0 : 2;
    m.basket(wall(9.49,6.2,3.675,1.56),dye,2.34,s*face);
    const f=wall(0,0,3.34);
    const curve: P[]=Array.from({length:17},(_,i)=>{
      const a=.055+.73*i/16;
      return [s*face*10.17*1.25*cos(a),(8.26+9.43*sin(a))*1.13,i===0 || i===16 ? .24 : .75];
    });
    m.festoon(f,curve,.359,dye);
    m.fall(f,curve[3],2.06,.33,dye,s*face);

    const facet=4.34*cos(PI/12);
    m.basket(wall(14,(2.09-.03*1.3)*.966,facet+.019+.205*1.3,1.12),dye+1,.93,s);
    // Use the outboard upper lancet. The centre bay carries a silk pennant.
    const a=PI/6, d=facet-.05+.205*1.65;
    m.basket(mount(s*1.25*(14+d*sin(a)),1.13*.966*(10.8-.03*1.65),52+face*d*cos(a),
      Math.atan2(s*sin(a)/1.25,face*cos(a)),1.28),dye,1.54,-s*face);
    const rail=wall(14,16.85,4.49+.02*1.24);
    m.festoon(rail,Array.from({length:15},(_,i)=>{
      const bend=sin(PI*i/14);
      return [(i/7-1)*2.27,-.63*bend,i===0 || i===14 ? .104 : .48+.19*bend];
    }),.26,dye+1);
  }
  for (const s of sides) for (const x of [21.5,30]) {
    m.basket(mount(s*x*1.25,(1.76-.03*4.27)*1.13,52-2.033-.205*4.27,PI,1.4),x===30 ? 1 : 3,.89,s);
  }
}

function palaceWindows(m: Flowers) {
  for (const s of sides) {
    const sill=(x: number,y: number,z: number,w: number,size: number)=>
      mount(s*x*1.25,(y-.03*w)*1.13,z+.205*w,0,size);
    m.basket(sill(9.28,2.09,-42+12.038,3.31,1.55),0,1.02,s);
    m.basket(sill(8.61,14.89,-42+12.03,2.26,1.61),4,2.1,s);
    for (const x of [29.375,47.875]) {
      const dye=x<30 ? 2 : 0;
      m.basket(sill(x,1.88,-44+9.024,4.24,1.63),dye,.92,s);
      for (const k of sides) {
        m.basket(sill(x+k*1.56*9.25/8,9.91,-44+9.024,2.24,1.32),
          dye+(k>0 ? 1 : 0),k<0 ? 1.5 : 2.28,k*s);
      }
    }
  }
}

function street(m: Flowers) {
  // Tie a posy to the outer cheek of one front post at each stall. The
  // front is already occupied by silk streamers, lamps and the sign.
  for (const s of sides) for (let i=0; i<4; i++) {
    const edge=i%2 ? 1 : -1;
    m.basket(mount(s*(22-2.41),1.71,30-15*i+edge*(3.53+.119),edge>0 ? 0 : PI,.34),
      i+(s>0 ? 2 : 0),1.67,s*edge);
  }
  // The two red handrails at the lantern pond share the parabolic bridge deck.
  for (const s of sides) {
    const f=mount(-51.7+s*.8,0,0,s*PI/2);
    for (const start of [2,7]) {
      const path: P[]=Array.from({length:17},(_,j)=>{
        const t=j/16, u=(start+3*t)/12, bend=sin(t*PI);
        return [-s*(8.06+16.54*u),1.25+1.64*(1-(2*u-1)**2)-.23*bend,j===0 || j===16 ? .07 : .18+.1*bend];
      });
      m.festoon(f,path,.145,start===2 ? 0 : 3);
    }
  }
}

/** Static festival decorations, in the coordinate space of the stage or hall. */
export function createPinkGarlands(compact: boolean, hall: boolean): THREE.Group {
  const group=new THREE.Group();
  group.name=hall ? '星殿 · 流苏花环' : '绯宫 · 垂花长廊';
  const silk=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide,emissive:0x180b16});
  silk.color.setRGB(1.48,1.47,1.52);
  const m=new Flowers(compact);
  const batch=(name: string) => {
    const mesh=new THREE.Mesh(m.finish(),silk);
    mesh.name=name;
    mesh.matrixAutoUpdate=false;
    group.add(mesh);
  };
  if (hall) {
    for (const s of sides) {
      hallSide(m,s);
      batch(s<0 ? '西廊 · 香槟花月' : '东廊 · 紫藤花月');
    }
  } else {
    gate(m); batch('朝阳门 · 蔷薇与绶带');
    palaceWindows(m); batch('彩窗 · 垂枝花篮');
    street(m); batch('灯市 · 繁花与红桥');
  }
  return group;
}

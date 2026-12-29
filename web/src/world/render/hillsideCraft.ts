import * as THREE from 'three';
import type { LodgeSite } from './lodgeSites';
import { Craft } from './marketCraft';
import { SURFACE } from './painterly/lodgePaint';

const { timber, board, brass, stoneDark, paper, bronze, leaf, steel } = SURFACE;
const chestnut = '#88442f', bark = '#4b2b30', honey = '#c78344', brassEdge = '#f6bd61';
const glass = '#ffcf72', maple = '#ad6038';
const sides = [-1, 1];

// The pitch and wall height belong to the building. All distances below
// are in its local metre frame. Keep new work inside hitsLodge's envelope:
// .27 outside the walls, .48 at the gable, no additions on the steps.
export function* hillsideCraft(a: LodgeSite, compact: boolean): Generator<void, THREE.BufferGeometry> {
  const c = new Craft(compact);
  const { half:w, d, lake, use, sector } = a, h = a.top - a.floor;
  const smith = use === 'forge', nest = use === 'companions';
  const paint = lake ? '#287583' : sector === 'sector-deep' ? '#9e4340' :
    sector === 'sector-arch' ? '#326671' : '#407756';
  const metal = smith ? '#bb653d' : brassEdge;
  const shade = smith ? '#463442' : bark;
  const warm = smith ? '#ffa148' : nest ? '#ffd689' : glass;
  const back = (off: number) => -d - off;

  // A continuous wall plate sits under the common rafters. The upright
  // dividing the two side windows carries a pair of splayed knee braces.
  for (const s of sides) {
    yield;
    const edge = (off: number) => s * (w + off);
    const upright = (v: number) => {
      c.box(chestnut,edge(.057),h/2+.32,v,.18,h-.64,.224,timber);
      c.box(shade,edge(.067),.84,v,.236,.29,.287,board);
      c.box(metal,edge(.087),.97,v,.248,.063,.302,bronze);
    };
    upright(-d + .12);
    if (lake) upright(d - .12);
    c.box(shade,edge(.085),h-.157,0,.254,.292,2*d+.30,board);
    c.box(honey,edge(.174),h-.31,0,.084,.06,2*d+.26,timber);
    if (lake) {
      // The boathouse ridge is parallel to the porch. The chapel lights
      // below sit on the masonry gable, not on either of its tiled pitches.
      c.box(bark,edge(.137),h+1.28,0,.091,1.48,1.48,board,0,0,Math.PI/4);
      c.box(paint,edge(.19),h+1.28,0,.072,1.27,1.27,board,0,0,Math.PI/4);
      c.column(brassEdge,edge(.245),h+1.28,0,.61,.064,brass,Math.PI/2,s*Math.PI/2);
      c.column(glass,edge(.283),h+1.28,0,.52,.052,paper,Math.PI/2,s*Math.PI/2);
      for (let i=0; i<4; i++)
        c.box(bark,edge(.319),h+1.28,0,.054,.064,1.04,board,0,0,i*Math.PI/4);
      c.jewel(brassEdge,edge(.355),h+1.28,0,.082,.146,.146,brass);
      yield;
      for (const t of sides) {
        c.beam(chestnut,[edge(.31),h+.055,t*(d+.39)],[edge(.31),h+3.65,0],.17,timber);
        c.beam(brassEdge,[edge(.401),h+.085,t*(d+.39)],[edge(.401),h+3.675,0],.054,brass);
      }
      c.box(chestnut,edge(.058),.43,0,.152,.884,2*d,board);
      c.box(honey,edge(.116),.912,0,.191,.109,2*d,timber);
      c.box(bark,edge(.071),1.94,0,.16,1.69,3.43,board);
      for (let i=-2;i<=2;i++) {
        c.box(i%2 ? glass : '#ffe59b',edge(.166),1.94,i*.638,.042,1.356,.543,paper);
        c.box(paint,edge(.187),2.255,i*.638,.062,.069,.559,board);
      }
      c.box(honey,edge(.124),1.106,0,.255,.139,3.64,timber);
      c.box(paint,edge(.121),2.806,0,.261,.173,3.68,board);
    } else {
      upright(0);
      for (const t of sides) {
        // Existing painted panes are .255 m outside the plaster. Seat
        // the lit glass just ahead of them but behind the two muntins.
        c.box(warm,edge(.26),1.989,t*1.77,.009,1.084,1.16,paper);
        c.beam(maple,[edge(.098),h-1.38,0],[edge(.098),h-.25,t*1.44],.159,timber);
        c.beam(chestnut,[edge(.075),h-1.20,t*(d-.145)],[edge(.075),h-.254,t*(d-1.13)],.167,timber);
        if (!compact) {
          c.box(honey,edge(.146),h-.486,t*1.139,.137,.30,.342,timber);
          c.jewel(metal,edge(.216),h-.503,t*1.139,.045,.067,.067,bronze);
        }
      }
      c.box(paint,edge(.162),h-1.089,0,.116,.48,.48,board,0,0,Math.PI/4);
      c.jewel(metal,edge(.21),h-1.089,0,.049,.153,.153,brass);
    }
  }

  // Reverse elevation. Draw the glazed central bay in relief, with
  // shoulders of different heights instead of a single flat light card.
  yield;
  c.box(chestnut,0,.94,back(.054),w*2,.48,.13,timber);
  c.box(shade,0,1.192,back(.067),w*2+.12,.115,.15,board);
  c.box(shade,0,h-.142,back(.088),w*2+.33,.238,.201,board);
  c.box(paint,0,h-.23,back(.192),w*2+.266,.076,.049,timber);
  c.box(shade,0,2.073,back(.063),3.16,1.77,.16,board);
  const sill = 1.399;
  for (let i=-1;i<=1;i++) {
    const x=i*.935, height=i===0 ? 1.426 : smith ? 1.426 : 1.165;
    c.box(warm,x,sill+height/2,back(.15),.803,height,.055,paper);
    c.box(chestnut,x,2.268,back(.191),.834,.072,.068,timber);
    if (smith) {
      for (const t of sides) c.box(shade,x+t*.161,2.104,back(.197),.062,1.443,.069,steel);
    } else {
      c.box(bark,x,sill+height/2,back(.186),.057,height,.056,timber);
      if (i!==0) c.box(paint,x,2.739,back(.165),.799,.215,.112,timber);
    }
  }
  c.box(honey,0,1.31,back(.107),3.38,.177,.301,timber);
  c.box(chestnut,0,2.947,back(.112),3.61,.162,.285,board);
  c.box(metal,0,2.908,back(.245),3.46,.057,.038,bronze);
  for (const s of sides) {
    yield;
    const x=s*(w-.103);
    c.box(chestnut,x,h/2+.32,back(.087),.266,h-.64,.18,board);
    c.beam(maple,[x,1.214,back(.096)],[s*2.26,2.752,back(.096)],.171,timber);
    c.box(paint,s*1.886,2.117,back(.096),.567,1.579,.157,timber);
    for (const y of [1.56,2.692]) {
      c.box(shade,s*1.886,y,back(.187),.59,.094,.044,board);
      if (!compact) c.jewel(metal,s*2.06,y,back(.231),.055,.055,.034,bronze);
    }
    c.box(honey,s*1.236,1.084,back(.16),.161,.334,.194,timber);
    if (!lake) {
      c.beam(chestnut,[s*1.57,2.95,back(.089)],[s*(w-.22),h-.156,back(.089)],.191,timber);
      const angle = -s*a.pitch;
      const length = (w+.216)/Math.cos(a.pitch), x=w*.5+.045;
      const y=h+a.ridge-x*Math.tan(a.pitch);
      c.box(bark,s*x,y-.053,back(.398),length,.217,.149,board,angle);
      c.box(paint,s*x,y-.066,back(.45),length,.112,.054,board,angle);
      c.beam(honey,[s*1.78,h-.039,back(.162)],[s*.316,h+a.ridge-.342,back(.162)],.152,timber);
    }
  }
  if (!lake) {
    yield;
    // A projecting lintel shelters the porch lamp. The smith has a copper
    // cage, the waystation a pointed lantern, the nursery a flower-shaped
    // finial. Even the lowest tip clears the high edge of the cloth awning.
    const end=h-.194, v=d+.691;
    c.box(shade,0,end,v,3.092,.169,.201,board);
    c.box(honey,0,end+.068,v+.072,3.131,.047,.101,timber);
    for (const s of sides) {
      c.box(chestnut,s*1.231,end,d+.389,.157,.156,.858,timber);
      c.beam(maple,[s*1.231,end-.414,d+.071],[s*1.231,end-.067,v],.131,timber);
      c.box(paint,s*1.231,end,v+.142,.252,.252,.064,board,Math.PI/4);
      c.jewel(metal,s*1.231,end,v+.181,.071,.071,.045,brass);
    }
    const y=3.979;
    c.box(shade,0,(end+y+.193)/2,v,.055,end-y-.193,.052,bronze);
    c.box(paint,0,y+.192,v,.611,.101,.409,board);
    c.box(warm,0,y,v,.39,.324,.299,paper);
    c.box(metal,0,y-.174,v,.493,.061,.363,brass);
    for (const s of sides) c.box(shade,s*.202,y,v,.046,.309,.344,bronze);
    if (smith) {
      for(const s of sides)c.box(metal,s*.076,y,v+.161,.031,.319,.033,bronze);
    } else if (nest) {
      for(const s of sides)c.puff(paint,s*.111,y-.228,v,.119,.065,.085,leaf,s*.24);
      c.jewel(metal,0,y-.238,v,.071,.098,.081,brass);
    } else c.jewel(metal,0,y-.239,v,.114,.126,.089,brass);
    yield;
    const crown = h + .46*a.ridge;
    c.box(shade,0,crown,back(.165),.981,1.038,.073,board);
    for (let i=-2;i<=2;i++)
      c.box(i%2?maple:paint,0,crown+i*.168,back(.225),.859,.118,.14,board,0,0,-.32);
    c.box(honey,0,crown-.521,back(.176),1.154,.106,.277,timber);
  }

  // At the kitchen sill: hanging herbs and blooms, a smith's crossed
  // hammers, or a brass compass rose with a long north point.
  yield;
  if (nest) {
    c.box(paint,0,1.369,back(.203),2.178,.211,.122,timber);
    c.box(metal,0,1.431,back(.247),2.222,.045,.039,brass);
    for (let i=-2;i<=2;i++) {
      const x=i*.39, y=1.556+.053*Math.cos(3*i+a.x);
      c.puff(i%2?'#4e9b53':'#8aa53e',x,y,back(.205),.237,.121,.06,leaf,i*.57);
      c.puff(i%2?'#f9cf63':'#f2908e',x+.061,y+.107,back(.216),.108,.109,.046,leaf);
    }
  } else if (smith) {
    for (const s of sides) {
      const v=back(s>0?.092:.188);
      c.beam(honey,[s*.567,3.132,v],[-s*.564,h-.561,v],.115,timber);
      c.box('#635263',-s*.512,h-.647,v,.677,.274,.129,steel,-s*.735);
      c.box(metal,-s*.503,h-.654,v-.057,.143,.298,.037,bronze,-s*.735);
    }
  } else if (!lake) {
    c.column(paint,0,h-1.13,back(.049),.801,.144,board,Math.PI/2,0);
    for (let i=0;i<8;i++) {
      const turn = i*Math.PI/4, r=i===0?.973:i%2?.447:.685;
      const at = (x:number,y:number):[number,number,number] =>
        [x*Math.cos(turn)-y*Math.sin(turn),h-1.13+y*Math.cos(turn)+x*Math.sin(turn),back(.163)];
      c.panel(i%2?honey:metal,brass,at(.141,.085),at(-.141,.085),at(0,r));
    }
    c.jewel(brassEdge,0,h-1.13,back(.183),.197,.197,.079,brass);
  } else {
    // The lake door and landing are kept open under the ridge. Two
    // shallow aprons and painted shutters flank the existing front panes.
    for (const s of sides) {
      yield;
      const x=s*a.windowX;
      c.box(chestnut,x,2.792,d+.111,1.863,.164,.266,timber);
      c.box(paint,x,1.107,d+.076,1.745,.3,.122,board);
      c.box(metal,x,1.212,d+.131,1.741,.061,.052,brass);
      for (const t of sides) {
        const u=x+t*.734;
        c.box(paint,u,2.027,d+.096,.291,1.373,.137,timber);
        c.box(honey,u,2.027,d+.189,.184,.184,.061,timber,Math.PI/4);
      }
      c.box(bark,s*(w-.08),1.648,d+.073,.315,3.36,.20,board);
      c.box(metal,s*(w-.08),.862,d+.102,.37,.135,.239,bronze);
      c.box(chestnut,s*2.824,.453,d+.07,3.07,.913,.14,board);
      c.box(chestnut,0,h-.102,s*(d+.124),w*2+.378,.218,.185,timber);
      // The separate masonry shell already owns the terracotta skin.
      // A dark continuous soffit and a drip lip give it a solid edge.
      c.box(bark,0,h+.211,s*(d+.349),2*w+.536,.381,.201,board);
      c.box(honey,0,h+.071,s*(d+.443),2*w+.532,.072,.061,timber);
      const n=compact?11:17;
      for (let i=0;i<n;i++) {
        const unit=(w*2+.47)/n;
        c.box(i%2?'#ba6044':'#934433',(i-(n-1)/2)*unit,h+.288,s*(d+.451),
          unit-.022,.218,.048,stoneDark);
      }
    }
  }

  // Craft emits indexed local positions and packed pigments. Expand once
  // into the inn's existing material channels, preserving the wind-free,
  // emissive paper lamps and wood grain without adding a material or draw.
  const g = yield* c.finishSteps();
  let complete = false;
  try {
    const local=g.getAttribute('position'), packed=g.getAttribute('pigment');
    const n=g.getAttribute('normal'), count=local.count;
    const attr=(size:number)=>new THREE.BufferAttribute(new Float32Array(count*size),size);
    const position=attr(3), normal=attr(3), grain=attr(2), ink=attr(4), plan=attr(3);
    for(let i=0;i<count;i++) {
      if (i%384===0) yield;
      const x=local.getX(i), y=local.getY(i), z=local.getZ(i);
      const nx=n.getX(i), nz=n.getZ(i);
      position.setXYZ(i,a.x+a.c*x+a.s*z,a.floor+y,a.z+a.c*z-a.s*x);
      normal.setXYZ(i,a.c*nx+a.s*nz,n.getY(i),a.c*nz-a.s*nx);
      const along=Math.abs(nx)>.71 ? z : x;
      grain.setXY(i,along,y+.09*Math.sin(along*.64)+.13*(x+z));
      ink.setXYZW(i,packed.getX(i),packed.getY(i),packed.getZ(i),packed.array[i*4+3]);
      plan.setXYZ(i,w,d,a.yaw);
    }
    g.deleteAttribute('pigment');
    g.setAttribute('room',local);
    for(const [key,value] of Object.entries({position,normal,grain,ink,plan})) g.setAttribute(key,value);
    g.boundingSphere=null;
    g.boundingBox=null;
    complete=true;
    return g;
  } finally {
    if(!complete) g.dispose();
  }
}

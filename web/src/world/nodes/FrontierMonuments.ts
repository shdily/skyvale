import { LandmarkNode, type LandmarkOptions, type Carving, type SanctuaryPalette } from './LandmarkNodes';
import {
  RuinCraft, STONE, ASH, TILE, LIGHT, LEAF, SILK, METAL, WATER, TAU, pearl, teal, honey,
  gold, brass, dark, jade, point, type Point,
} from './ruinCraft';

const pi=Math.PI, red='#bd4935', onyx='#343755', bark='#734733';
const sides=[-1,1];
const polar=(r:number,a:number,y:number,z:number):Point=>[r*Math.cos(a),y+r*Math.sin(a),z];

function column(c:RuinCraft, palette:SanctuaryPalette, x:number,z:number,top:number,r=.68,flame=false) {
  const height=top-2.62;
  c.drum(palette.base,[x,1.92,z],r*1.68,.54);
  c.drum(palette.edge,[x,2.27,z],r*1.41,.24);
  c.drum(brass,[x,2.43,z],r*1.25,.087,METAL);
  c.drum(palette.wall,[x,2.47+height/2,z],r,height,STONE,true);
  for(let i=0;i<5;i++) {
    const a=i*TAU/5;
    c.rod(palette.edge,[x+.95*r*Math.sin(a),2.48,z+.95*r*Math.cos(a)],
      [x+.63*r*Math.sin(a),top-.23,z+.63*r*Math.cos(a)],r*.158,STONE,true);
  }
  c.drum(gold,[x,top-.24,z],r*.93,.14,METAL);
  c.drum(palette.base,[x,top,z],r*1.3,.34);
  if(flame) {
    c.drum(gold,[x,top+.28,z],r*1.02,.18,METAL);
    c.gem(palette.lamp,[x,top+r*1.2+.3,z],r*.65,r*1.3,r*.65);
  }
}

function arch(c:RuinCraft,p:SanctuaryPalette,r:number,y:number,z:number,start=0,length=pi) {
  c.band(p.wall,[0,y,z],r,.94,1.06,STONE,start,length);
  c.band(brass,[0,y,z],r+.49,.12,1.13,METAL,start,length);
  c.band(p.base,[0,y,z],r-.375,.37,1.15,STONE,start,length);
  c.band(p.lamp,[0,y,z],r-.45,.068,1.19,LIGHT,start,length);
  const n=Math.ceil(length*r/1.4);
  for(let i=0;i<=n;i++) {
    const a=start+i*length/n;
    c.box(i%3?p.base:p.edge,polar(r,a,y,z),[1.09,i%3?.096:.4,1.22],STONE,a);
    if(i%3===0)c.gem(p.lamp,polar(r,a,y,z+.63),.263,.145,.155,LIGHT,a);
  }
}

function fountain(c:RuinCraft,p:SanctuaryPalette,x:number,z:number,r:number,y:number) {
  c.drum(p.base,[x,1.71,z],r+.35,.12);
  c.drum(p.wall,[x,(1.73+y)/2,z],r,y-1.73);
  c.drum('#287682',[x,y+.02,z],r*.91,.05,WATER);
  c.horizontal(p.edge,[x,y+.11,z],r-.12,.42,.27,STONE);
  c.horizontal(gold,[x,y+.26,z],r-.12,.087,.052);
  for(let i=0;i<3;i++)c.horizontal(teal,[x,y+.056,z],r*(.28+i*.18),.04,.018,LIGHT);
}

function wing(c:RuinCraft, side:number, root:Point, scale:number,tint:string) {
  const [x,y,z]=root;
  for(let i=0;i<6;i++) {
    const t=i/5;
    const a:Point=[x+side*.65*t*scale,y-.32*t*scale,z-.22*t];
    const b:Point=[x+side*(4.1-1.58*t)*scale,y+(3.74-4.19*t)*scale,z-.84*t];
    c.rod(i%2?tint:gold,a,b,(.37-t*.096)*scale,METAL,true);
    c.rod(i%2?gold:tint,[a[0],a[1],a[2]+.29],[b[0],b[1],b[2]+.22],.062*scale);
  }
}

/** Square-cut yards with bowed cloth. The spar curves in depth instead of
 * presenting a straight triangle to every approach camera. */
function sail(c:RuinCraft,x:number,z:number,y:number,h:number,w:number,tint:string) {
  c.rod(bark,[x,y,z],[x,y+h+.6,z],.158,ASH,true);
  c.gem(gold,[x,y+h+.64,z],.19,.38,.19,METAL);
  const at=(v:number,u:number):Point=>[
    x+u*w*(1-.67*v), y+h*(.12+.858*v)-.38*Math.abs(u),
    z+Math.sin(v*pi)*(.16+.107*h)*(1-.33*Math.abs(u)),
  ];
  for(let j=0;j<9;j++) {
    const v=j/9, next=(j+1)/9;
    const a=at(v,0),b=at(next,0),mid=at((j+.5)/9,0);
    const pitch=Math.atan2(b[2]-a[2],b[1]-a[1]);
    c.box(j===0||j===7?gold:tint,mid,[w*2*(1-.67*v),Math.hypot(b[1]-a[1],b[2]-a[2])+.06,.087],SILK,0,0,pitch);
  }
  for(const b of [0,1])c.rod(brass,at(b,-1),at(b,1),.118);
  for(const s of sides)c.rod(gold,[x,y+h+.46,z],at(0,s),.041);
}

function keeper(c:RuinCraft,p:SanctuaryPalette,x:number,z:number,h:number,r:number) {
  c.drum(p.base,[x,2.08,z],r*1.24,.87);
  c.drum(p.wall,[x,2.48+(h-2.48)/2,z],r,h-2.48,STONE,true);
  for(let k=0;k<3;k++) {
    const t=(k+1)*.25,y=2.48+(h-2.48)*t;
    c.drum(k===1?p.roof:brass,[x,y,z],r*(1.03-.35*t),k===1?.63:.135,k===1?TILE:METAL);
  }
  c.drum(p.base,[x,h,z],r*1.14,.46);
  c.drum(gold,[x,h+.25,z],r*1.16,.092,METAL);
  c.drum(p.lamp,[x,h+1.24,z],r*.66,1.94,LIGHT);
  for(let i=0;i<8;i++){
    const a=TAU*i/8;
    c.drum(brass,[x+r*.72*Math.sin(a),h+1.26,z+r*.72*Math.cos(a)],.069,2,METAL);
  }
  c.drum(p.base,[x,h+2.28,z],r*1.04,.147);
  c.spire(p.roof,[x,h+3.37,z],r*1.2,2.16);
  c.spire(gold,[x,h+4.76,z],.225,1.07,METAL);
}

const dawn: Carving=(c,p)=>{
  arch(c,p,6.46,8.8,-.25,.28,TAU-.68);
  c.band(gold,[0,8.8,-.2],5.26,.12,.3,METAL,.36,TAU-1.14);
  for(const s of sides) {
    column(c,p,s*7.3,-.75,8.3,1.08,true);
    c.rod(p.base,[s*7.35,2.1,.32],[s*5.35,5.9,.31],.76,STONE,true);
    c.rod(gold,[s*6.27,10.4,-.46],[s*7.38,8.47,-.74],.157);
  }
  c.drum(dark,[0,2.04,1.04],2.47,.8);
  c.horizontal(brass,[0,2.45,1.04],2.36,.15,.068);
  return {center:[0,8.8,.24],radius:3.84,golden:false};
};

const well: Carving=(c,p)=>{
  fountain(c,p,0,.4,6.1,3.09);
  for(const s of sides) {
    column(c,p,s*6.8,-.7,8.24,1.17);
    c.rod(gold,[s*6.8,8.36,-.69],[0,10.22,-.68],.235);
    for(let j=0;j<4;j++) {
      const x=s*(6.14-j*.69), y=8.55+j*.18;
      c.rod(brass,[x,y,-.67],[x,y-1.22-j*.51,-.67],.039);
      c.gem(teal,[x,y-1.29-j*.51,-.67],.27,.62,.27);
    }
  }
  arch(c,p,6.8,8.37,-.74);
  return {center:[0,8.25,-.26],radius:2.87,golden:false};
};

const canyon: Carving=(c,p)=>{
  for(const s of sides) {
    for(let k=0;k<6;k++){
      const h=5+4*Math.sin(.8*k+.3*s)+.67*k;
      c.rock(k%2?p.base:p.wall,[s*(6.3+k*.72),1.88+h*.4,-3.1+k*.86],[2.16,h*.69,2.47],STONE,s*.14,k);
    }
    sail(c,s*5.1,1.1,2.45,s<0?9.1:11.6,2.33,s<0?red:pearl);
  }
  c.rod(brass,[-5.1,11.4,1.08],[5.1,13.66,1.08],.095);
  return {center:[0,7.27,.28],radius:2.38};
};

const vault: Carving=(c,p)=>{
  for(let i=-1;i<=1;i++) {
    const x=i*5.16, h=i===0?7.65:5.24, tone=[red,jade,onyx][i+1];
    c.box(p.wall,[x,1.66+h/2,-1.1],[4.89,h,4.65]);
    c.band(p.edge,[x,h+1.64,-1.1],2.11,.63,4.69,STONE,0,pi);
    c.box(tone,[x,1.68+h/2,1.28],[3.26,h,.18],TILE);
    c.drum(p.base,[x,h+1.66,1.37],1.72,.23,TILE);
    c.band(gold,[x,h+1.68,1.49],1.69,.21,.23,METAL,0,pi);
    for(const s of sides)c.box(brass,[x+s*1.68,1.68+h/2,1.47],[.19,h,.26],METAL);
    c.band(brass,[x,4.65,1.72],.74,.19,.26);
    c.box(gold,[x,4.28,1.68],[1.1,.88,.29],METAL);
    c.gem(honey,[x,4.38,1.88],.17,.31,.08);
  }
  return {center:[0,9.1,1.91],radius:1.66};
};

const springs: Carving=(c,p)=>{
  for(const s of sides) {
    fountain(c,p,s*5.24,.2,4.3,s===1?3.42:2.51);
    column(c,p,s*7.67,-4.43,s===1?7.58:6.47,.79,true);
    for(let i=0;i<4;i++)c.drum(bark,[s*(3.33+i*1.16),2.44,5.09],.19,1.6,ASH);
    for(let i=0;i<3;i++)c.rod(brass,[s*(3.33+i*1.16),3.12,5.09],[s*(4.49+i*1.16),3.12,5.09],.096);
  }
  arch(c,p,7.58,6.42,-4.43,.035,pi-.07);
  c.rod(brass,[-7.66,6.56,-4.25],[7.66,7.83,-4.25],.13);
  return {center:[0,7.61,-2.96],radius:3.41,tilt:-.15,golden:false};
};

const observatory: Carving=(c,p)=>{
  const r=6.21,y=8.72;
  for(let i=0;i<8;i++) {
    const a=(i+.5)*TAU/8;
    column(c,p,r*Math.sin(a),r*Math.cos(a),y,.64);
    c.band(i%2?brass:p.roof,[0,y,0],r,i%2?.17:.32,.33,i%2?METAL:TILE,0,pi/2,0,a-pi/2);
  }
  c.horizontal(p.wall,[0,y,0],r,.86,.61,STONE);
  c.horizontal(gold,[0,y+.33,0],r,.96,.125);
  c.horizontal(p.roof,[0,y+3.52,0],5.09,.41,.43,TILE);
  c.horizontal(brass,[0,14.79,0],1.46,.49,.26);
  c.spire(gold,[0,15.78,0],.34,2.12,METAL);
  return {center:[0,7.39,0],radius:3.65,tilt:-.23};
};

function antlers(c:RuinCraft,y:number,z:number) {
  for(const side of sides) {
    c.rod(brass,[0,y,z],[side*2.87,y+1,z],.32,METAL,true);
    c.rod(gold,[side*2.87,y+1,z],[side*4.15,y+3.67,z-.41],.24,METAL,true);
    for(let i=0;i<3;i++) {
      const x=.91+i*.93;
      c.rod(gold,[side*x,y+x*.35,z],[side*(x-.42),y+1.9+i*.76,z-.52],.15,METAL,true);
    }
  }
}

const gallery: Carving=(c,p)=>{
  for(let i=-1;i<=1;i++) {
    const z=i*4.18;
    for(const s of sides)column(c,p,s*4.74,z,6.63,.85);
    arch(c,p,4.75,6.51,z);
  }
  antlers(c,11.17,4.21);
  for(const s of sides)c.box(p.roof,[s*4.73,6.86,0],[.53,.57,9.5],TILE);
  return {center:[0,6.65,-3.44],radius:2.61};
};

const astrolabe: Carving=(c,p)=>{
  c.drum(p.base,[0,2.66,0],3.23,2.09,STONE,true);
  c.drum(gold,[0,3.72,0],2.97,.21,METAL);
  c.drum(p.roof,[0,4.57,0],1.87,1.62,TILE,true);
  c.band(brass,[0,9.1,0],5.09,.52,.31,METAL,0,TAU,.57);
  c.band(teal,[0,9.1,0],5.37,.077,.19,LIGHT,0,TAU,.57);
  c.band(gold,[0,9.1,0],5.66,.18,.21,METAL,0,TAU,-.68,.44);
  for(const side of sides)wing(c,side,[side*.26,13.65,0],.87,jade);
  for(let i=0;i<8;i++) {
    const a=i*TAU/8;
    c.rod(brass,point(a,2.5,3.65),point(a,6.7,1.76),.216);
    c.gem(teal,point(a,6.7,1.86),.22,.42,.22);
  }
  return {center:[0,9.12,0],radius:3.61};
};

const falcon: Carving=(c,p)=>{
  keeper(c,p,0,-1.34,9.78,2.75);
  for(const s of sides) {
    wing(c,s,[s*2,8.2,-.3],1.36,brass);
    column(c,p,s*5.47,1.12,5.3,.76);
  }
  c.gem(gold,[0,9.93,1.5],1.73,1.3,1.16,METAL);
  c.gem(dark,[0,9.5,2.48],.74,.93,.71,METAL);
  return {center:[0,6.26,2.26],radius:1.95,golden:true};
};

const tide: Carving=(c,p)=>{
  for(let i=0;i<7;i++) {
    const z=5.71-i*1.42;
    c.box(i%2?p.wall:p.edge,[0,1.76+i*.34,z],[12.41-i*.73,.51+i*.68,1.41]);
    c.box(teal,[0,1.95+i*.68,z+.71],[11.97-i*.73,.056,.04],LIGHT);
  }
  for(let i=0;i<3;i++)c.band(i===1?gold:p.wall,[0,9,-3.3],5.73-i*.57,.48,.91,i===1?METAL:STONE,.82,TAU-1.71);
  for(const s of sides)column(c,p,s*6.81,1.8,4.55,.68,true);
  return {center:[.68,9.35,-2.39],radius:2.34};
};

const amberTree: Carving=(c,p)=>{
  const root:Point=[0,1.69,-1],fork:Point=[.87,6.5,-1.22],top:Point=[-.37,10.23,-1.36];
  c.rod(bark,root,fork,1.63,ASH,true);
  c.rod(bark,fork,top,1.23,ASH,true);
  for(let i=0;i<11;i++) {
    const a=i*TAU/11;
    const base=point(a,5.8+.8*Math.sin(a*3),1.66);
    const joint=point(a,2.16,2.24);
    c.rod(bark,[.1,3.76,-1],joint,.65,ASH,true);
    c.rod(bark,joint,base,.43,ASH,true);
    const u=point(a,3.37,8.29+Math.cos(a*3));
    const v=point(a,5.3+Math.sin(5*a),11.6+Math.cos(a*3)*1.23);
    c.rod(bark,i%2?fork:top,u,.59,ASH,true);
    c.rod('#a76d37',u,v,.38,ASH,true);
    for(let k=0;k<3;k++) {
      const b=a+k*2.4;
      c.rock(k===0?'#da7a2c':k===1?'#ecaa3d':'#ffd364',
        [v[0]+Math.cos(b),v[1]+k*.59,v[2]+Math.sin(b)], [1.66,1.19,1.76],LEAF,.26,b);
    }
    c.rod(brass,v,[v[0],v[1]-2,v[2]],.061);
    c.gem(honey,[v[0],v[1]-2,v[2]],.32,.71,.32);
  }
  for(const s of sides)column(c,p,s*5.94,3.68,4.42,.61,true);
  return {center:[.31,6.17,2.12],radius:1.74,golden:true};
};

const leap: Carving=(c,p)=>{
  for(let k=0;k<6;k++) {
    const a=k*.36-1.13,h=2.04+k*1.19;
    const v=point(a,8.71,h);
    c.drum(p.base,[v[0],h/2+.74,v[2]],1.71,h-1.4,STONE,true);
    c.drum(p.edge,v,1.62,.29);
    c.horizontal(teal,[v[0],h+.156,v[2]],1.29,.092,.04,LIGHT);
  }
  for(const s of sides) {
    column(c,p,s*6.36,-3.27,8.8,.91,true);
    c.rod(p.base,[s*3,1.76,-3.33],[s*6.28,7.34,-3.25],.87,STONE,true);
  }
  arch(c,p,6.34,8.67,-3.27);
  antlers(c,14.9,-3.22);
  return {center:[0,9.68,-2.44],radius:4.19};
};

const mirrors: Carving=(c,p)=>{
  const glass=['#de6d66','#ffb659','#edea84','#60dbb8','#5ac8ea','#888ce5','#db94d5'];
  for(let i=0;i<7;i++) {
    const a=i*TAU/7+pi*.5, v=polar(6.02,a,8.95,.01);
    c.gem(p.base,v,3.02,1.51,.61,STONE,a);
    c.gem(gold,[v[0],v[1],.19],2.79,1.35,.69,METAL,a);
    c.gem(glass[i],[v[0],v[1],.51],2.46,1.19,.74,LIGHT,a);
  }
  c.drum(p.base,[0,3.53,.29],1.12,3.79,STONE,true);
  c.drum(brass,[0,5.34,.29],.96,.19,METAL);
  c.gem(teal,[0,5.61,.29],.52,.59,.54);
  c.band(brass,[0,8.95,-.29],5.58,.59,.64);
  for(const s of sides)column(c,p,s*3.73,-.41,5.07,.97);
  return {center:[0,8.95,.47],radius:2.64,golden:false};
};

const drydock: Carving=(c,p)=>{
  c.box(dark,[0,1.96,0],[3.72,.58,13.9],ASH);
  for(let i=0;i<7;i++) {
    const z=-6.32+i*2.03, r=4.85-.22*(i-3)**2;
    for(const s of sides) {
      c.rod(p.base,[s*1.38,2.2,z],[s*r,4.68,z],.54,ASH,true);
      c.rod(p.edge,[s*r,4.58,z],[s*(r+1.67),7.31,z-.22],.39,STONE,true);
      c.rod(brass,[s*(r+1.62),7.22,z-.2],[s*(r+1.2),8.13,z-.7],.18,METAL,true);
    }
  }
  c.drum(p.base,[0,3.84,-.5],2.88,4.31,STONE,true);
  for(let i=0;i<4;i++)c.drum(i%2?brass:red,[0,3+i*.94,-.5],2.68-i*.164,.228,i%2?METAL:TILE);
  for(let i=0;i<7;i++) {
    const v=point(i*TAU/7,1.71,6.21);
    c.gem(i%2?honey:'#ff764b',[v[0],v[1],v[2]-.5],.47,1.13+.26*Math.cos(i),.55);
  }
  return {center:[0,10.17,-.53],radius:2.76};
};

const anchor: Carving=(c,p)=>{
  arch(c,p,6.56,8.44,-2.52,.1,pi-.2);
  for(const s of sides)column(c,p,s*6.51,-2.51,9.02,1.12,true);
  c.rod(onyx,[0,3,0],[0,11,0],.83);
  c.rod(brass,[-3.47,8.51,0],[3.47,8.51,0],.64);
  for(const s of sides) {
    c.rod(dark,[0,2.76,0],[s*3.29,3.77,0],.7);
    c.rod(dark,[s*3.25,3.73,0],[s*4.41,5.57,0],.73);
    c.gem(brass,[s*4.17,5.29,0],.88,1.55,.74,METAL,-s*.46);
    for(let k=0;k<9;k++){
      const t=k/8;
      c.band(k%2?brass:dark,[s*(2.1+t*4.29),8.49-2.08*Math.sin(t*pi)+.68*t,-t*2.41],
        .453,.179,.2,METAL,0,TAU,0,k%2?1.46:.14);
    }
  }
  return {center:[0,11.18,.12],radius:2.47};
};

const frost: Carving=(c,p)=>{
  keeper(c,{...p,wall:'#cde7fc',lamp:teal},0,-1.17,12.49,3.24);
  for(let i=0;i<12;i++) {
    const a=i*TAU/12;
    if(i===0)continue;
    c.gem(i%2?'#98ddfb':pearl,point(a,6.09,3.39),.92,2.75+Math.cos(a*3),.83,TILE,.26*Math.sin(a));
  }
  for(const s of sides)c.rod(p.base,[s*5.1,1.84,.62],[s*1.71,8.46,-1.07],.94,STONE,true);
  return {center:[0,8.94,1.76],radius:2.13,golden:false};
};

const bridge: Carving=(c,p)=>{
  fountain(c,p,0,0,6.24,1.96);
  c.rod(brass,[0,7.88,.1],[0,6.16,.1],.064);
  c.gem(honey,[0,5.5,.1],.47,.76,.47);
  for(const y of [4.91,6.1]) c.drum(gold,[0,y,.1],.32,.13,METAL);
  for(const s of sides) {
    column(c,p,s*7.13,-1.17,9.49,.79,true);
    c.band(p.base,[0,1.99,2.06*s],5.91,.89,.52,STONE,.12,pi-.24);
  }
  const at=(t:number,z:number):Point=>[7.2*Math.cos(t),2.23+6*Math.sin(t),z];
  for(let i=0;i<19;i++){
    const a=(i+.5)*pi/19;
    c.box(i%2?p.edge:p.wall,at(a,0),[1.22,.32,4.17],STONE,a-pi/2);
    for(const s of sides) {
      const v=at(a,s*2.13),top:Point=[v[0],v[1]+1.24,v[2]];
      c.rod(brass,v,top,.112);
      if(i%3===0)c.gem(honey,top,.24,.37,.24);
      if(i<18) {
        const u=at(a+pi/19,s*2.13);
        c.rod(red,top,[u[0],u[1]+1.24,u[2]],.111,ASH);
      }
    }
  }
  return {center:[0,11.85,-.76],radius:2.14};
};

const twins: Carving=(c,p)=>{
  for(const s of sides) {
    keeper(c,{...p,lamp:s===1?honey:teal},s*5.18,-.35,9.47,2.04);
    for(let k=0;k<4;k++)c.gem(s===1?honey:teal,[s*5.18,3.5+k*1.21,1.59],.237,.44,.27);
    c.rod(gold,[s*5.08,11.13,-.28],[s*1.5,10.17,.32],.117);
  }
  c.rod(gold,[-1.5,10.17,.32],[1.5,10.17,.32],.117);
  c.horizontal(brass,[0,1.74,.1],2.19,.24,.14);
  return {center:[0,7.54,.28],radius:2.15,golden:false};
};

const sails: Carving=(c,p)=>{
  for(let i=0;i<7;i++) {
    const a=(i-3)*.433;
    const x=7.56*Math.sin(a),z=-6.72*Math.cos(a);
    column(c,p,x,z,4.23,.77);
    sail(c,x,z,4.3,5.67+1.47*(3-Math.abs(i-3)),1.36,i%3===0?red:pearl);
    c.box(dark,[x,3.37,z+.74],[.87,1.31,.17],ASH);
    for(let j=0;j<3;j++)c.box(gold,[x,3.01+j*.33,z+.84],[.49-.069*j,.052,.036],METAL);
  }
  for(let i=0;i<6;i++)c.horizontal(i%2?brass:bark,[0,1.722,1.87],1.9+i*.51,.18,.064,i%2?METAL:ASH);
  return {center:[0,6.62,.89],radius:3.17};
};

const seaEye: Carving=(c,p)=>{
  fountain(c,p,0,0,7.31,2.24);
  for(let i=0;i<8;i++) {
    const a=(i+.5)*TAU/8,h=3.28+3.17*(1-Math.cos(a));
    const v=point(a,7.11,h+.29);
    c.gem(p.base,v,1.22,h,1.21,STONE,.22*Math.sin(a));
    c.gem(teal,point(a,7.14,2*h-.38),.49,1.41,.52);
  }
  for(let i=0;i<3;i++) {
    c.band(i===1?teal:brass,[0,6.97,0],4.4+.57*i,i===1?.098:.26,.29,i===1?LIGHT:METAL,
      -.75*i,TAU-1.54,-.51+i*.42,.29*i);
  }
  return {center:[0,7,0],radius:3.44,golden:false};
};

const crown: Carving=(c,p)=>{
  const y=9.33;
  c.band(bark,[0,y,0],5.36,.64,.73,ASH);
  c.band(brass,[0,y,0],5.68,.139,.87);
  c.band(honey,[0,y,0],5.1,.108,.89,LIGHT);
  for(let i=0;i<12;i++) {
    const a=i*TAU/12;
    c.rod(brass,polar(2.62,a,y,0),polar(6.56,a,y,0),.22);
    c.gem(gold,polar(6.42,a,y,0),.59,.319,.31,METAL,a);
  }
  for(const s of sides) {
    column(c,p,s*5.31,-.76,6.91,1.05,true);
    wing(c,s,[s*5.03,y,.12],1.12,pearl);
  }
  for(let i=-2;i<=2;i++)c.spire(gold,[i*1.17,14.89-.24*i*i,0],.65,3.34-.46*Math.abs(i),METAL);
  c.drum(p.base,[0,2.14,0],3.94,1.0);
  c.drum(p.edge,[0,2.88,0],3.42,.5);
  return {center:[0,y,.18],radius:2.94};
};

const carvings: Record<string,Carving> = {
  '1.1':dawn, '1.2':well, '1.3':canyon, '1.4':vault, '1.5':springs,
  '2.1':observatory, '2.2':gallery, '2.3':astrolabe, '2.4':falcon, '2.5':tide, '2.6':amberTree, '2.7':leap,
  '3.1':mirrors, '3.2':drydock, '3.3':anchor, '3.4':frost, '3.5':bridge,
  '3.6':twins, '3.7':sails, '3.8':seaEye, '3.9':crown,
};

export function createLandmark(options: LandmarkOptions): LandmarkNode {
  return new LandmarkNode(options,carvings[options.def.chapterId] ?? dawn);
}

import { stripe, sillGarden } from './marketOrnament';
import type { Shop } from './marketLayout';
import { Craft, cream, ink, lamp, oak, trim, FABRIC, LAMP, STONE, TILE, WOOD } from './marketCraft';

// All shop fronts face the long market street. Outer walls have real windows
// and eaves too, since the terraces can be approached from the meadow.
const sides=[-1,1];
function windowPane(c:Craft,x:number,y:number,z:number,sign:number,color:string,shutters=false){
  c.box(ink,x,y,z,1.75,2.12,.19,WOOD);
  stripe(c,lamp,x,y,z+sign*.11,1.42,1.83,LAMP);
  c.box(color,x,y-1.02,z+sign*.091,2.02,.18,.23,WOOD);
  stripe(c,ink,x,y,z+sign*.132,.11,1.97);
  if(c.compact)return;
  stripe(c,ink,x,y+.18,z+sign*.147,1.55,.12);
  if(shutters)for(const s of sides){
    c.box(color,x+s*1.09,y,z,.37,2,.17,WOOD);
    for(const k of sides)stripe(c,ink,x+s*1.09,y+k*.69,z+sign*.1,.41,.092);
  }
}

function highRoof(c:Craft,b:Shop,x:number,w:number,rise:number){
  const {z,h,d,tile,coat}=b;
  const half=w/2+.55, end=d/2+.71;
  const ridge=h+rise;
  for(const s of sides){
    const g=z+s*d/2, tip=z+s*end;
    c.panel(coat,0,[x-w/2,h,g],[x+w/2,h,g],[x,ridge,g]);
    c.beam(oak,[x,h,g],[x,ridge,g],.24);
    for(const a of sides)c.beam(oak,[x+a*w*.29,h,g],[x,h+rise*.62,g],.165);
    c.panel(tile,TILE,[x,ridge,z-end],[x+s*half,h,z-end],[x+s*half,h,z+end],[x,ridge,z+end]);
    c.box(ink,x+s*half,h,z,.24,.31,d+1.55,WOOD);
    for(const a of sides)c.beam(oak,[x+a*half,h,tip],[x,ridge,tip],.23);
    if(!c.compact)c.ring(trim,x,h+rise*.43,g+s*.16,.48);
  }
  c.box(ink,x,ridge,z,.33,.28,d+1.73,WOOD);
}

function lowRoof(c:Craft,b:Shop,rise:number){
  const {x,z,w,d,h,tile}=b, run=w/2+.72, depth=d/2+.72, spine=w*.23;
  for(const s of sides){
    const end=x+s*run, peak=x+s*spine;
    c.panel(tile,TILE,[x-spine,h+rise,z],[x+spine,h+rise,z],[x+run,h,z+s*depth],[x-run,h,z+s*depth]);
    c.panel(tile,TILE,[end,h,z-depth],[end,h,z+depth],[peak,h+rise,z]);
    c.box(ink,end,h,z,.25,.24,depth*2,WOOD);
    c.box(ink,x,h,z+s*depth,run*2,.24,.25,WOOD);
    for(const a of sides)c.beam(ink,[peak,h+rise,z],[end,h,z+a*depth],.19);
  }
  c.box(ink,x,h+rise,z,spine*2+.29,.28,.27,WOOD);
}

// Goods can be browsed from both sides of the open gallery counter.
function gallery(c:Craft,b:Shop,f:number){
  const {x,z,w,d,trim:color,coat}=b;
  c.box(coat,x,2.25,z-f*(d*.5-.18),w,4.5,.36,STONE);
  for(const s of sides){
    const side=x+s*(w*.5-.18), shelf=x+s*(w*.5-.87);
    c.box(coat,side,2.25,z,.36,4.5,d,STONE);
    c.box(color,x+s*(w*.5-.6),2.25,z+f*(d*.5-.35),.65,4.5,.65,WOOD);
    c.beam(oak,[x+s*(w*.5-.6),3,z+f*(d*.5-.35)],[x+s*(w*.5-2),4.37,z+f*(d*.5-.35)],.29);
    c.box(ink,shelf,.46,z,1.1,.92,d-3,WOOD);
    for(const level of [1,2]){
      c.box(oak,shelf,level,z,1.1,.14,d-3,WOOD);
      for(let k=-3;k<=3;k++){
        const fabric=[color,trim,cream,'#cc5460','#3db8ae'][(k+3+level)%5];
        c.box(fabric,shelf,level+.34,z+k*.93,.86,.53,.71,FABRIC);
        if(!c.compact)c.box(trim,shelf,level+.34,z+k*.93,.88,.55,.11);
      }
    }
    c.column(lamp,x+s*2.1,3.76,z,.32,.76,LAMP);
    windowPane(c,x+s*2,2.24,z-f*(d*.5-.36),f,color);
  }
  c.box(oak,x,.54,z-f*2.4,5,1.08,1.14,WOOD);
  c.box(color,x,1.13,z-f*2.4,5.3,.18,1.3,WOOD);
  c.box(trim,x,1.02,z-f*2.4,5.22,.11,1.23);
  c.box('#ce6b56',x,.015,z+f*1.18,3.75,.03,4.4,FABRIC);
  for(const a of sides)c.box(trim,x+a*1.63,.034,z+f*1.18,.091,.015,4.3);
}

export function house(c:Craft,b:Shop){
  const {x,z,w,d,h,style,coat,tile,trim:color}=b;
  const f=z<0?1:-1, front=z+f*d*.5;
  const hollow=style==='arcade', sill=hollow?4.42:0;
  c.box(coat,x,(h+sill)/2,z,w,h-sill,d);
  if(hollow)gallery(c,b,f);
  else{
    c.box('#b4927c',x,.42,z,w+.24,.84,d+.24,STONE);
    c.box(ink,x,1.69,front,2.91,3.38,.34,WOOD);
    c.box(color,x,1.56,front+f*.18,2.41,3.12,.09,WOOD);
    for(const j of [-1,0,1])c.box(ink,x+j*.92,1.52,front+f*.233,.105,3.04,.08,WOOD);
    for(const j of [.26,1.75,2.84])c.box(oak,x,j,front+f*.25,2.39,.16,.072,WOOD);
    for(const s of sides){
      c.box(lamp,x+s*.45,2.31,front+f*.242,.63,.77,.09,LAMP);
      c.jewel(trim,x+s*.21,1.36,front+f*.29,.117);
      windowPane(c,x+s*w*.322,2.22,front+f*.11,f,color,true);
    }
    const edge=w*.31;
    for(let j=0;j<7;j++){
      const a=x-edge+2*edge*j/7, e=a+2*edge/7;
      const hue=j%2?cream:color;
      c.panel(hue,FABRIC,[a,4.31,front],[e,4.31,front],[e,3.81,front+f*1.4],[a,3.81,front+f*1.4]);
      c.box(hue,(a+e)/2,3.64,front+f*1.4,e-a,.36,.075,FABRIC);
    }
    c.box(ink,x,3.86,front+f*1.33,2*edge+.32,.13,.14,WOOD);
  }
  for(const y of [4.38,h-.17,...(h>10?[7.6]:[])]){
    c.box(ink,x,y,z,w+.35,.27,d+.35,WOOD);
    c.box(color,x,y+.16,z,w+.39,.083,d+.39,WOOD);
  }
  const topRows=h>10?[6,9]:[(h+4.35)*.5];
  for(const s of sides){
    const flank=x+s*w*.5, wall=z+s*d*.5;
    for(const a of sides)c.box(oak,flank,h*.5,z+a*(d*.5-.16),.33,h,.34,WOOD);
    for(const j of [-1,1]){
      c.box(oak,x+j*w*.185,(h+4.35)*.5,wall,.211,h-4.35,.23,WOOD);
      for(const y of topRows){
        c.box(ink,flank,y,z+j*d*.245,.24,2.04,1.67,WOOD);
        const side=flank+s*.14, u=z+j*d*.245;
        c.panel(lamp,LAMP,[side,y-.845,u-.67],[side,y+.845,u-.67],[side,y+.845,u+.67],[side,y-.845,u+.67]);
        c.box(color,flank+s*.174,y,u,.09,1.84,.14,WOOD);
      }
    }
    for(const y of topRows)for(const j of [-1,0,1]){
      windowPane(c,x+j*w*.325,y,wall+s*.046,s,color,s===f&&style!=='hip');
    }
    if(!hollow && s!==f)for(const j of [-1,1])windowPane(c,x+j*w*.24,2.1,wall+s*.11,s,color);
  }
  const gardens=style==='hip' ? [0] : sides;
  for(const j of gardens)sillGarden(c,b,x+j*w*.325,topRows[0]-1.017,front,f);
  if(style==='twin'){
    for(const s of sides)highRoof(c,b,x+s*w*.25,w*.5-.65,4.1);
  }else if(style==='gable')highRoof(c,b,x,w,4.95);
  else lowRoof(c,b,style==='hip'?2.64:3.88);
  if(style==='dormer'){
    for(const a of sides){
      const dx=x+a*w*.218,dz=front-f*1.03;
      c.box(coat,dx,h+1.11,dz,2.67,2.37,2.35);
      highRoof(c,{...b,z:dz,d:2.35,h:h+2.29},dx,2.67,1.47);
      windowPane(c,dx,h+1.19,dz+f*1.197,f,color);
    }
  }else if(style==='tower'){
    c.column(coat,x,h+3.55,z,2.05,4.7,STONE);
    for(const a of sides)c.column(ink,x,h+5.73+a*.23,z,2.28,.22,WOOD);
    c.cone(tile,x,h+7.28,z,2.73,2.87,TILE);
    c.jewel(trim,x,h+8.73,z,.33);
  }
  const stack=x+w*.28, back=z-f*d*.19;
  c.box('#ab6754',stack,h+2.33,back,1.1,4.63,1.18,STONE);
  c.box(ink,stack,h+4.7,back,1.36,.31,1.43,STONE);
  c.box('#d88058',stack,h+4.96,back,1.16,.22,1.25,STONE);
}

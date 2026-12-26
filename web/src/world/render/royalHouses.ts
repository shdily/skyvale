import { FABRIC, LAMP, STONE, TILE, WOOD, type Craft } from './marketCraft';
import { couplets, palaceLight } from './royalFestival';
import { BOTH, facing, HOUSES, type Mansion } from './royalParcels';
import { amber, biscuit, chalk, copper, frame, gold, ice, ink, lancet, lathe, oak, pennon,
  pi, rose, sea, shadow, terminal, type Ward } from './royalCraft';

function roof(c:Craft,m:Mansion) {
  const {x,z,w,d,h,rise,tile,style}=m;
  const a=w*.5+.78,b=d*.5+.91,top=h+rise;
  c.box(shadow,x,h-.22,z,a*2,.52,b*2,WOOD);
  c.box(chalk,x,h-.51,z,w+.91,.24,d+.91);
  if(style==='baron'){
    // Two pitches separated by a low eave, with a small belvedere above.
    const row=(sx:number,sz:number,t:number):[number,number,number]=>{
      const k=t===0?1:t===1?.61:.28;
      return [x+a*sx*k,h-.08+(t===0?0:t===1?.75:1)*rise,z+b*sz*k];
    };
    for(const s of BOTH)for(let j=0;j<2;j++){
      c.panel(tile,TILE,row(1,s,j),row(-1,s,j),row(-1,s,j+1),row(1,s,j+1));
      c.panel(tile,TILE,row(s,-1,j),row(s,1,j),row(s,1,j+1),row(s,-1,j+1));
    }
    c.box(gold,x,top,z,a*.61,.39,b*.61);
    c.box(ink,x,top+.27,z,a*.49,.39,b*.49);
    c.jewel(gold,x,top+.93,z,.47,.93,.47,LAMP);
  } else {
    const gable=style==='inn'||style==='attic';
    const pin=style==='guild'?.65:.43;
    const ridge=gable?a:a*pin;
    for(const s of BOTH){
      c.panel(tile,TILE,[x-a,h,z+s*b],[x+a,h,z+s*b],[x+ridge,top,z],[x-ridge,top,z]);
      c.panel(gable?m.wall:tile,gable?STONE:TILE,[x+s*a,h,z-b],[x+s*a,h,z+b],[x+s*ridge,top,z]);
      if(gable){
        for(const v of BOTH)c.beam(chalk,[x+s*a,h,z+v*b],[x+s*a,top,z],.29,0);
        c.box(oak,x+s*a,h+rise*.23,z,.25,rise*.49,b*1.19,WOOD);
        c.box(amber,x+s*a,h+rise*.24,z,.36,rise*.37,.91*b,LAMP);
      }
    }
    c.box(m.style==='forge'?copper:gold,x,top,z,ridge*2+.3,.31,.37);
  }
  if(style==='guild'||style==='baron'){
    // A projecting corner turret has a tapered, corbelled base.
    const u=x+w*.39,v=z+facing(m)*d*.445;
    lathe(c,u,v,8,[[.19,h-4.19],[1.51,h-2.78],[1.51,h+2.36]],m.wall,STONE);
    terminal(c,u,v,h+1.73,1.82,Math.max(3,rise-1.4),tile,8);
  }else {
    const u=x-w*.31,v=z-d*.151;
    const high=top+.89;
    c.box(biscuit,u,high-rise*.5,v,1.45,rise,1.36,STONE);
    c.box(m.accent,u,high,v,1.66,.41,1.58);
    c.box(ink,u,high+.41,v,1.18,.59,.85,STONE);
  }
}

function dormer(c:Craft,m:Mansion,u:number,face:number) {
  const p=frame(m.x,m.z,face===1?0:pi);
  const y=m.h+.24,d=m.d*.5-.34;
  c.box(m.wall,...p(u,y+1.03,d-1.15),2.66,2.46,2.6,STONE);
  c.box(ink,...p(u,y+1.12,d+.21),1.63,1.83,.12);
  c.box(amber,...p(u,y+1.12,d+.28),1.19,1.46,.11,LAMP);
  c.panel(m.wall,STONE,p(u-1.35,y+2.21,d+.15),p(u+1.35,y+2.21,d+.15),p(u,y+3.82,d+.15));
  c.box(oak,...p(u,y+1.12,d+.35),.11,1.51,.15,WOOD);
  for(const s of BOTH){
    c.panel(m.tile,TILE,p(u,y+3.82,d+.44),p(u+s*1.71,y+1.93,d+.44),
      p(u+s*1.71,y+1.93,d-3.8),p(u,y+3.82,d-3.8));
    c.beam(gold,p(u,y+3.82,d+.44),p(u+s*1.71,y+1.93,d+.44),.17,0);
  }
}

function bay(ward:Ward,m:Mansion,u:number,side:number,index:number) {
  const {body:c,detail:f}=ward;
  const a=side===1?0:pi,p=frame(m.x,m.z,a),depth=m.d*.5;
  const tall=m.h>9.3;
  const height=tall?2.82:2.31;
  const jamb=2.61;
  const bottom=tall?m.h-4.37:m.h-3.54;
  const tint=index%4===0?ice:amber;
  for(const y of tall?[1.38,bottom]:[bottom]) {
    const at=(x:number,h:number,v:number)=>p(u+x,y+h,depth+v);
    if(m.style==='guild'||m.style==='baron'){
      lancet(c,...at(0,0,0),a,jamb,height+.46,tint,false);
      f.box(gold,...at(0,height*.44,.137),.1,height*.89,.16,0,0,a);
    }else{
      const pane=(off:number,half:number,y0:number,y1:number,k:string,kind:number)=>{
        c.panel(k,kind,at(-half,y0,off),at(half,y0,off),at(half,y1,off),at(-half,y1,off));
      };
      pane(.045,jamb*.51,0,height,oak,WOOD);
      pane(.079,jamb*.426,.19,height-.19,tint,LAMP);
      for(const s of BOTH){
        f.box(m.accent,...at(s*jamb*.573,height*.5,.12),.53,height,.16,WOOD,0,a+s*.18);
        for(const level of [.21,height-.24])
          f.box(copper,...at(s*jamb*.573,level,.24),.41,.13,.12,0,0,a);
      }
      f.box(oak,...at(0,height*.5,.11),.13,height,.17,WOOD);
      f.box(oak,...at(0,height*.61,.13),jamb,.11,.17,WOOD);
    }
    f.box(chalk,...at(0,-.09,.16),3.03,.23,.46,0,0,a);
    if(index%2===0&&y>4){
      f.box(m.accent,...at(0,-.29,.27),2.59,.46,.65,WOOD);
      for(let j=-2;j<=2;j++){
        const green=j%2?sea:'#488649';
        f.jewel(green,...at(j*.42,.01,.48),.33,.39,.34);
        f.jewel(j%2?rose:'#ffa259',...at(j*.42,.18,.67),.22,.21,.17);
      }
    }
  }
}

function doorway(ward:Ward,m:Mansion){
  const {body:c,detail:f}=ward;
  const a=facing(m)===1?0:pi;
  const p=frame(m.x,m.z+facing(m)*m.d*.5,a);
  const width=m.style==='forge'?2.21:1.57;
  c.box(ink,...p(0,1.93,.11),width*2+.46,3.64,.27,STONE);
  c.box(oak,...p(0,1.84,.26),width*2,3.45,.17,WOOD);
  couplets(f,m.x,m.z+facing(m)*m.d*.5,a,width+.48);
  for(const s of BOTH){
    for(let i=0;i<3;i++) {
      const u=s*(.5+i)*width/3;
      f.box(i%2?m.accent:shadow,...p(u,1.84,.327),width*.296,3.31,.089,WOOD);
    }
    f.box(copper,...p(s*width*.51,2.28,.38),width,.14,.086);
    f.jewel(gold,...p(s*.25,1.73,.42),.159,.18,.116);
    const u=s*(width+.49);
    f.box(ink,...p(u,3.66,.35),.13,.12,.77,WOOD);
    palaceLight(f,...p(u,3.22,.74),.378);
  }
  const widthRoof=m.w*.277;
  const y=m.style==='forge'?4.43:4.33;
  for(let i=0;i<7;i++){
    const u=widthRoof*(i/3.5-1),v=u+widthRoof/3.5;
    const tint=i%2?chalk:m.accent;
    c.panel(tint,FABRIC,p(u,y,.17),p(v,y,.17),p(v,y-.57,1.76),p(u,y-.57,1.76));
    f.panel(tint,FABRIC,p(u,y-.57,1.76),p(v,y-.57,1.76),p((u+v)/2,y-1,1.76));
  }
  f.box(copper,...p(0,y-.59,1.68),widthRoof*2+.15,.11,.17,0,0,a);
}

export function streets(ward:Ward,side:number,northern:boolean){
  const {body:c,detail:f}=ward;
  for(const [i,m] of HOUSES.entries()){
    if(Math.sign(m.x)!==side || (m.z<0)!==northern)continue;
    const {x,z,w,h,d,wall,style}=m;
    c.box(wall,x,h*.5-.16,z,w,h+.32,d,STONE);
    c.box(biscuit,x,.51,z,w+.5,.91,d+.5,STONE);
    c.box(m.accent,x,h*.44,z,w+.39,.33,d+.34,WOOD);
    for(const s of BOTH)for(const t of BOTH){
      c.box(m.accent,x+s*(w*.5-.1),h*.49,z+t*(d*.5-.1),.59,h,.59,WOOD);
      f.box(chalk,x+s*(w*.5-.1),.72,z+t*(d*.5-.1),.86,1.28,.86,STONE);
    }
    roof(c,m);
    const face=facing(m);
    const front=z+face*d/2;
    const angle=face===1?0:pi;
    for(const s of BOTH){
      const q=x+s*w*.31;
      bay(ward,m,s*w*.31,face,i+(s+1)*.5);
      if(style!=='baron')dormer(f,m,s*w*.27,face);
      if(style==='inn'||style==='attic') {
        f.beam(oak,[x+s*(w*.5-.12),h-1,front+.22*face],
          [q,h*.46,front+.22*face],.23);
      }
      for(const v of [-.24,.24]){
        lancet(f,x+s*w*.5,h-4.43,z+d*v,s*pi/2,1.79,3.18,amber,!ward.compact);
      }
    }
    if(h>9.3)lancet(f,x,h-4.27,front,angle,2.32,3,ice,true);
    if(style==='guild'||style==='baron'){
      pennon(f,x-w*.19,h-.67,front+face*.39,1.33,3.91,angle,m.accent);
    }
    // Rear windows are visible from the wall walk and from both outer gates.
    for(const u of [-.29,0,.29]){
      lancet(f,x+w*u,h*.38,z-face*d*.5,pi+angle,2.1,3,amber,false);
    }
    doorway(ward,m);
  }
}

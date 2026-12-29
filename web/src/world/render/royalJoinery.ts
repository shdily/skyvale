import { LAMP, STONE, TILE, type Craft } from './marketCraft';
import { couplets, palaceLight } from './royalFestival';
import { BOTH, facing, type Mansion } from './royalParcels';
import { amber, biscuit, chalk, copper, frame, gold, ice, ink, lancet, pi, rose, sea, tau, type Ward } from './royalCraft';

// Glazed crests carry the colour down from each roof to its fanlight,
// door panels and cornice. The limestone and lacquer still vary by plot.
const sapphire = { glaze:'#245da6', lip:'#458ad4', deep:'#172f64', glass:'#79d5ff' };
const jade = { glaze:'#107e78', lip:'#39aba0', deep:'#12475a', glass:'#7ef3da' };
const violet = { glaze:'#71459e', lip:'#9c72cc', deep:'#42266d', glass:'#c1a6f1' };
const ruby = { glaze:'#b33551', lip:'#e06154', deep:'#741f3a', glass:'#ffb07e' };
const houses = {
  baron:[violet,sapphire], guild:[jade,sapphire], inn:[sapphire,ruby],
  attic:[ruby,jade], forge:[violet,ruby],
};
export type Residence = Mansion & typeof sapphire;

export function residence(plot:Mansion):Residence {
  // Independent of parcel enumeration and camera detail level.
  const variant = Math.abs(Math.round(plot.x - plot.z*.25)) % 2;
  return {...plot, ...houses[plot.style][variant]};
}

/** Gold bezels and alternating glass petals share the wall's existing batch. */
export function roseGlass(c:Craft,m:Residence,x:number,y:number,z:number,yaw:number,r:number) {
  const p=frame(x,z,yaw), count=c.compact?8:12;
  const at=(i:number,k:number,d:number)=>{
    const t=tau*i/count;
    return p(Math.cos(t)*r*k,y+Math.sin(t)*r*k,d);
  };
  for(let i=0;i<count;i++){
    c.panel(ink,0,at(i,1,0),at(i+1,1,0),at(i+1,.91,.058),at(i,.91,.058));
    c.panel(gold,0,at(i,.91,.058),at(i+1,.91,.058),at(i+1,.79,.048),at(i,.79,.048));
    c.panel(m.deep,0,at(i,.79,.048),at(i+1,.79,.048),p(0,y,.048));
    c.panel(i%2?m.glass:amber,LAMP,at(i+.5,.14,.068),at(i+.106,.49,.068),
      at(i+.5,.73,.068),at(i+.894,.49,.068));
    c.panel(gold,0,at(i,.22,.079),at(i+1,.22,.079),p(0,y,.126));
  }
}

function flowerBox(c:Craft,m:Residence,x:number,y:number,z:number,yaw:number,w:number) {
  const p=frame(x,z,yaw);
  c.box(m.deep,...p(0,y-.27,.177),w,.32,.33,STONE,0,yaw);
  const count=c.compact?3:5;
  for(let i=0;i<count;i++){
    const u=w*((i+.5)/count-.5),h=y+.058+.046*(i%2);
    c.panel(i%2?sea:'#4e8d58',0,p(u-.28,h-.18,.306),p(u-.25,h+.146,.285),
      p(u+.254,h+.011,.285),p(u+.264,h-.18,.306));
    c.panel(i%2?rose:'#ffa34f',0,p(u-.14,h,.337),p(u,h+.159,.337),p(u+.14,h,.337),p(u,h-.142,.337));
    if(!c.compact)c.panel(chalk,0,p(u-.05,h,.356),p(u,h+.066,.356),p(u+.064,h,.356),p(u,h-.046,.356));
  }
}

// The coloured lights remain visible when street filigree is culled. The
// tracery sits in front of the glass and never touches the collision plane.
function windowBay({body:c,detail:f,compact}:Ward,m:Residence,x:number,y:number,z:number,
                   a:number,w:number,h:number,tint:string,front=false,flowers=false) {
  const p=frame(x,z,a);
  lancet(c,x,y,z,a,w,h,tint,false);
  const pane=(u:number,v:number,d=.096)=>p(u*w,y+v*h,d);
  f.panel(gold,0,pane(-.028,.05),pane(.028,.05),pane(.028,.726),pane(-.028,.726));
  f.panel(ink,0,pane(-.411,.385,.111),pane(.411,.385,.111),pane(.411,.417,.111),pane(-.411,.417,.111));
  for(const s of BOTH){
    f.panel(gold,0,pane(0,.658),pane(.36*s,.51),pane(.36*s,.56),pane(0,.717));
    if(!compact || front) {
      f.panel(chalk,STONE,pane(s*.5,-.026),pane(s*.562,-.026),pane(s*.562,.676),pane(s*.5,.676));
      f.panel(m.deep,0,pane(s*.194,.055),pane(s*.238,.055),pane(s*.238,.56),pane(s*.194,.56));
    }
  }
  f.panel(m.glass,LAMP,pane(0,.699,.131),pane(.125,.775,.131),pane(0,.868,.131),pane(-.125,.775,.131));
  if(front || !compact){
    // A bevel and two mitred returns form a closed sill against the wall.
    const span=w*.5+.16;
    const edge=(u:number)=>p(u,y-.048,.343);
    for(const s of BOTH){
      const level=y+(s>0?.012:-.166);
      f.panel(chalk,STONE,p(-span,level),p(span,level),edge(span),edge(-span));
      f.panel(chalk,STONE,p(s*span,y+.012),p(s*span,y-.166),edge(s*span));
    }
  }
  if(flowers)flowerBox(f,m,x,y,z,a,w);
}

const doorHalf=(m:Residence)=>m.style==='forge'?2.21:1.57;
const canopyHalf=(m:Residence)=>Math.min(m.w*.288,doorHalf(m)+1.54);

export function facadeWindows(ward:Ward,m:Residence,index:number) {
  const {x,z,w,d,h}=m,face=facing(m),a=face===1?0:pi;
  const front=z+face*d/2,back=z-face*d/2,tall=h>9.3;
  const outside=w*.5-.69, inside=canopyHalf(m)+.14;
  const span=Math.min(2.61,outside-inside),u=(inside+outside)*.5;
  const upper=tall?h-4.27:h-3.59, height=tall?3.03:2.46;
  for(const s of BOTH){
    const left=(s===1?1:0)+index;
    const tint=left%4===0?ice:amber;
    windowBay(ward,m,x+s*u,upper,front,a,span,height,tint,true,left%2===0 && upper>4);
    if(tall)windowBay(ward,m,x+s*u,1.28,front,a,span,Math.min(3,h*.44-1.56),amber,true);
    for(const v of BOTH){
      const side=z+d*v*.245;
      windowBay(ward,m,x+s*w/2,upper,side,s*pi/2,1.89,height,v===1?amber:m.glass);
      if(tall)windowBay(ward,m,x+s*w/2,1.29,side,s*pi/2,1.63,2.68,amber);
    }
  }
  if(tall)windowBay(ward,m,x,upper,front,a,2.26,height,ice,true);
  for(const u of [-.29,0,.29]){
    windowBay(ward,m,x+w*u,upper,back,pi+a,2.1,height,u===0?m.glass:amber);
    if(tall)windowBay(ward,m,x+w*u,1.33,back,pi+a,1.99,2.66,amber);
  }
}

// Stone plinths and a gilded string course, with small carved brackets
// just below the soffit. Everything below it stays against the four walls.
export function stonework({body:c,detail:f,compact}:Ward,m:Residence) {
  const {x,z,w,d,h}=m;
  c.box(m.wall,x,h*.5-.16,z,w,h+.32,d,STONE);
  // Set the front edge behind the door leaves. Other walls retain the
  // full depth of the stone courses, with no separate buried end caps.
  const plinth=(color:string,y:number,height:number,depth:number)=>{
    const front=depth*.43;
    c.box(color,x,y,z-facing(m)*(depth-front)*.5,w+depth*2,height,d+depth+front,STONE);
  };
  plinth(biscuit,.46,.91,.245);
  plinth(chalk,.97,.18,.27);
  const belt=h>9.3?h*.44:h*.365;
  c.box(m.deep,x,belt,z,w+.29,.32,d+.29);
  c.box(gold,x,belt+.14,z,w+.33,.084,d+.33);
  for(const s of BOTH)for(const t of BOTH) {
    const u=x+s*(w*.5-.095),v=z+t*(d*.5-.095);
    // Wrap the two exposed faces of the corner. The sides return into
    // the masonry, so no hidden inner post or floating strips are needed.
    const corner=(batch:Craft,tint:string,low:number,high:number,base:number,cap:number,k:number)=>{
      const at=(a:number,b:number,y:number):[number,number,number]=>[u+s*a,y,v+t*b];
      for(const side of BOTH){
        const end=(r:number,y:number)=>side<0?at(-r,.086,y):at(.086,-r,y);
        batch.panel(tint,k,at(base,base,low),end(base,low),end(cap,high),at(cap,cap,high));
      }
    };
    corner(c,chalk,1.26,h-.59,.319,.319,STONE);
    c.box(m.deep,u,.72,v,.86,1.28,.86,STONE);
    corner(f,gold,1.347,1.528,.436,.319,0);
    corner(f,biscuit,h-1.263,h-.607,.319,.412,STONE);
  }
  for(const yaw of [0,pi,pi/2,-pi/2]){
    const p=frame(x,z,yaw),end=Math.abs(yaw)===pi/2;
    const extent=end?d:w,depth=(end?w:d)*.5;
    const n=Math.max(4,Math.round(extent/(compact?2.4:2.02)));
    for(let i=1;i<n;i++){
      const u=extent*(i/n-.5);
      const at=(off:number,k:number)=>p(u+off,h-.58-.38*k,depth+.344-.186*k);
      f.panel(i%2?m.glaze:m.deep,0,at(-.208,0),at(.208,0),at(.114,1),at(-.114,1));
      f.panel(gold,0,at(-.114,1),at(.114,1),p(u,h-1.11,depth+.117));
    }
  }
}

// A folded enamel porch replaces a flat awning. Its crown, curved front
// and supporting brackets fit the existing 3.29–5.1 m overhead volume.
function portico({body:c,detail:f,compact}:Ward,m:Residence,a:number) {
  const p=frame(m.x,m.z+facing(m)*m.d/2,a),w=canopyHalf(m);
  const step=(u:number,d:number,drop=0)=>{
    const h=4.99-.42*Math.abs(u)+.181*Math.abs(u)**4;
    return p(u*w*(.87+.13*d),h-.61*d-drop,1.75*d);
  };
  const welt=(batch:Craft,u:number,r:number)=>{
    for(const side of BOTH){
      const v=u+side*r/w;
      batch.panel(gold,0,step(u,0,-r),step(u,1,-r),step(v,1),step(v,0));
    }
  };
  for(const s of BOTH) {
    const cuts=compact?3:5;
    for(let i=0;i<cuts;i++){
      const u=s*i/cuts,v=s*(i+1)/cuts;
      c.panel(i%2?m.glaze:m.lip,TILE,step(u,0),step(v,0),step(v,1),step(u,1));
      c.panel(m.deep,0,step(u,0,.278),step(v,0,.278),step(v,1,.278),step(u,1,.278));
      for(const [top,bottom,tint] of [[0,.078,gold],[.078,.201,m.deep],[.201,.278,gold]] as const){
        c.panel(tint,0,step(u,1,top),step(v,1,top),step(v,1,bottom),step(u,1,bottom));
      }
      if(!compact && i>0)welt(f,u,.037);
    }
    c.panel(m.deep,0,step(s,0),step(s,1),step(s,1,.278),step(s,0,.278));
    welt(c,s,.068);
    const u=s*(doorHalf(m)+.49);
    f.beam(copper,p(u,3.465,.16),p(u,4.077,1.14),.178,0);
    f.panel(gold,0,p(u-.063,3.84,.74),p(u+.063,3.84,.74),p(u+.063,4.32,.74),p(u-.063,4.32,.74));
    palaceLight(f,...p(u,3.837,.74),.242);
  }
  welt(c,0,.084);
  // The round seal is set across both courses of the valance.
  for(const [r,tint,off] of [[.35,m.deep,1.769],[.286,gold,1.79],[.197,m.glass,1.817]] as const){
    f.panel(tint,tint===m.glass?LAMP:0,p(-r,4.215,off),p(0,4.215+r,off),p(r,4.215,off),p(0,4.215-r,off));
  }
}

export function doorway(ward:Ward,m:Residence){
  const {body:c,detail:f}=ward;
  const a=facing(m)===1?0:pi,p=frame(m.x,m.z+facing(m)*m.d/2,a);
  const w=doorHalf(m);
  const face=(u:number,v:number,y:number,Y:number,depth:number,tint:string,batch:Craft)=>{
    batch.panel(tint,0,p(u,y,depth),p(v,y,depth),p(v,Y,depth),p(u,Y,depth));
  };
  face(-w-.23,w+.23,.099,3.78,.171,ink,c);
  face(-w,w,.12,3.698,.188,m.deep,c);
  couplets(f,m.x,m.z+facing(m)*(m.d/2-.155),a,w+.49);
  for(const s of BOTH){
    const u=s*(w+.49);
    c.box(chalk,...p(u,2.11,.069),.64,4.1,.231,STONE);
    f.box(m.deep,...p(u,.241,.113),.83,.258,.31,STONE);
    f.box(gold,...p(u,3.469,.166),.87,.184,.29);
    for(const [bottom,top] of [[.39,1.28],[1.54,3.49]]){
      for(const [inset,tint,off] of [[.093,gold,.205],[.173,m.accent,.218],[.227,m.deep,.231]] as const){
        const left=s*inset,right=s*(w-inset),y=bottom+inset*.48,Y=top-inset*.48;
        f.panel(tint,0,p(left,y,off),p(right,y,off),p(right,Y,off),p(left,Y,off));
      }
    }
    face(s*w*.045,s*w*.975,1.375,1.474,.261,copper,f);
    const stud=s*.285;
    for(const k of BOTH)for(const j of BOTH)
      f.panel(gold,0,p(stud+k*.162,1.72,.232),p(stud,1.72+j*.19,.232),p(stud,1.72,.409));
  }
  c.box(chalk,...p(0,3.87,.088),w*2+.61,.348,.303,STONE);
  face(-w-.28,w+.28,3.67,3.76,.249,gold,f);
  portico(ward,m,a);
}

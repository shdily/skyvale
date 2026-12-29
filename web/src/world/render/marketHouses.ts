import { sillGarden } from './marketOrnament';
import { casement, storefront, trade } from './marketJoinery';
import type { Shop } from './marketLayout';
import { cream, ink, lamp, oak, trim, FABRIC, LAMP, STONE, TILE, WOOD, type Craft, type Point } from './marketCraft';

const sides=[-1,1];
const copper='#c16b38', brick='#ac5941', cedar='#653338';

// A folded ceramic saddle over the seam, swept up at both ends. Each end
// has a brass ferrule and a dark triangular return below the lip.
function ridge(c:Craft,x:number,y:number,z:number,length:number,alongZ:boolean) {
  const pos=(d:number,u:number,v:number):Point=>alongZ?[x+u,y+v,z+d]:[x+d,y+v,z+u];
  const end=length*.5;
  for(const s of sides){
    const foot=s*.224;
    if(!c.compact){
      const count=Math.floor(end/1.183);
      for(let j=-count;j<=count;j++){
        const d=j*1.183;
        c.panel(trim,0,pos(d-.067,foot,-.049),pos(d+.067,foot,-.049),pos(d+.067,0,.21),pos(d-.067,0,.21));
      }
    }
    c.panel(copper,TILE,pos(-end,foot,-.069),pos(end,foot,-.069),pos(end,0,.189),pos(-end,0,.189));
    c.panel(cedar,WOOD,pos(-end,foot,-.069),pos(end,foot,-.069),pos(end,foot,-.197),pos(-end,foot,-.197));
    for(const a of sides){
      const root=end*a,tip=(end+.427)*a;
      c.panel(trim,0,pos(root,foot,-.069),pos(tip,foot,.037),pos(tip,0,.35),pos(root,0,.189));
      c.panel(ink,WOOD,pos(root,foot,-.197),pos(tip,foot,-.114),pos(tip,foot,.037),pos(root,foot,-.069));
      c.panel(copper,0,pos(tip,foot,.037),pos(tip,0,.35),pos(tip,0,-.114),pos(tip,foot,-.114));
      c.panel(cedar,WOOD,pos(root,foot,-.197),pos(tip,foot,-.114),pos(tip,0,-.114),pos(root,0,-.197));
    }
  }
}

function attic(c:Craft,b:Shop,x:number,y:number,z:number,sign:number,half:number,rise:number) {
  const p=(u:number,v:number,d=.069):Point=>[x+u,y+v,z+sign*d];
  const small=rise<2, r=small?.269:half<4?.602:.739, centre=rise*.396;
  for(const s of sides){
    const foot=half*.684*s;
    c.panel(oak,WOOD,p(foot,0),p(foot-.28*s,0),p(0,rise*.662),p(0,rise*.749));
    const verge=b.style==='twin'&&s*(b.x-x)>0?.83:.972;
    c.panel(b.trim,WOOD,p(half*verge*s,0),p(half*(verge-.197)*s,0),p(0,rise*.789),p(0,rise*.99));
    if(!small&&!c.compact) {
      c.panel(trim,0,p(half*(verge-.032)*s,0,.084),p(half*(verge-.069)*s,0,.084),p(0,rise*.901,.084),p(0,rise*.938,.084));
    }
  }
  c.panel(cedar,WOOD,p(-.137,0,.086),p(.137,0,.086),p(.137,rise-.117,.086),p(-.137,rise-.117,.086));
  // Petalled glass set behind alternating enamel and gilt voussoirs.
  const arc=(j:number,scale:number,d:number)=>{
    const a=(j+.5)*Math.PI/4;
    return p(Math.sin(a)*r*scale,centre+Math.cos(a)*r*scale,d);
  };
  const pieces=small?4:8,step=8/pieces;
  for(let j=0;j<8;j+=step){
    c.panel(j%2?trim:copper,0,arc(j,1,.128),arc(j+step,1,.128),arc(j+step,.731,.165),arc(j,.731,.165));
    c.panel(j%2?lamp:'#fa9b51',LAMP,arc(j,.731,.165),arc(j+step,.731,.165),p(0,centre,.184));
    if(!small&&!c.compact)c.panel(ink,WOOD,arc(j,.735,.18),arc(j+.14,.735,.18),p(0,centre,.194));
  }
}

// Gables share the slope and copper cutwork in marketArchitecture.ts. The
// two inner pitches of a twin end at a common valley rather than crossing.
function highRoof(c:Craft,b:Shop,x:number,w:number,rise:number) {
  const {z,h,d,tile,coat}=b;
  const half=w*.5+.55,depth=d*.5+.71,top=h+rise;
  for(const a of sides) {
    const inner=b.style==='twin'&&(b.x-x)*a>0;
    const run=inner?b.w*.25:half,drop=rise*run/half,edge=x+a*run,low=top-drop;
    const slope=(t:number,s:number,dy=0):Point=>[x+a*run*t,top-drop*t+dy,z+s*depth];
    const course=(color:string,t:number,u:number)=>c.panel(color,TILE,
      slope(t,-1),slope(t,1),slope(u,1),slope(u,-1));
    course(tile,0,.787);
    course(b.style==='twin'?'#85363d':'#ab382a',.787,.953);
    course(copper,.953,1);
    if(!inner){
      // A soffit and two fascia faces make the overhang thick from below.
      c.panel(ink,WOOD,slope(1,-1),slope(1,1),slope(1,1,-.243),slope(1,-1,-.243));
      c.panel(oak,WOOD,slope(1,-1,-.243),slope(1,1,-.243),[edge-a*.585,low-.243,z+depth],[edge-a*.585,low-.243,z-depth]);
    }
    for(const s of sides){
      const face=z+s*d*.5;
      const p=(t:number,dy:number,dz:number):Point=>[x+a*run*t,top-drop*t+dy,face+s*dz];
      c.panel(coat,0,[x,h,face],p(0,0,0),p(1,0,0));
      if(inner)c.panel(coat,0,[x,h,face],p(1,0,0),[edge,h,face]);
      c.panel(cedar,WOOD,p(0,-.222,0),p(1,-.222,0),p(1,-.222,.71),p(0,-.222,.71));
      c.panel(oak,WOOD,p(0,0,.71),p(1,0,.71),p(1,-.222,.71),p(0,-.222,.71));
      if(!inner){
        c.panel(ink,WOOD,p(1,-.243,.71),p(1,-.222,.71),[edge-a*.585,low+drop*.585/run-.222,face+s*.71],
          [edge-a*.585,low-.243,face+s*.71]);
      }
    }
  }
  if(rise>2){
    const f=z<0?1:-1;
    const span=b.style==='twin'?b.w*.5:half*2-.307;
    c.box(cedar,x,h-.113,z+f*(d*.5+.593),span,.235,.257,WOOD);
  }
  for(const s of sides)attic(c,b,x,h,z+s*d*.5,s,half,rise);
  ridge(c,x,top,z,d+.928,true);
}

function lowRoof(c:Craft,b:Shop,rise:number) {
  const {x,z,w,d,h,tile}=b;
  const run=w*.5+.72,depth=d*.5+.72,spine=w*.23;
  const p=(a:number,s:number,t:number,dy=0):Point=>
    [x+a*(spine+(run-spine)*t),h+rise*(1-t)+dy,z+s*depth*t];
  // Bellcast lower pitch, hand-laid darker courses and raised hip rolls.
  for(const s of sides){
    const course=(hue:string,t:number,u:number,v:number,y:number)=>{
      c.panel(hue,TILE,p(-1,s,t,v),p(1,s,t,v),p(1,s,u,y),p(-1,s,u,y));
      if(t===0)c.panel(hue,TILE,p(s,1,0),p(s,-1,u,y),p(s,1,u,y));
      else c.panel(hue,TILE,p(s,-1,t,v),p(s,1,t,v),p(s,1,u,y),p(s,-1,u,y));
    };
    course(tile,0,.738,0,-.177);
    course(b.style==='tower'?'#1a455e':'#a63934',.738,.929,-.177,-.061);
    course(tile,.929,1,-.061,0);
    for(const a of sides) {
      const seam=(t:number,dy:number,u:number):Point=>{
        const q=p(a,s,t,dy+.113-Math.abs(u)*.82);
        q[0]+=a*u;
        q[2]-=s*u*.46;
        return q;
      };
      for(const r of sides) {
        const u=r*.137;
        c.panel(r===1?copper:brick,TILE,seam(0,0,0),seam(0,0,u),seam(.738,-.177,u),seam(.738,-.177,0));
        c.panel(trim,0,seam(.738,-.177,0),seam(.738,-.177,u),seam(1,0,u),seam(1,0,0));
      }
    }
    const apron=(a:number,v:number,lip:number):Point=>[x+a*(w*.5+lip),h+v,z+s*(d*.5+lip)];
    const side=(a:number,v:number,lip:number):Point=>[x+s*(w*.5+lip),h+v,z+a*(d*.5+lip)];
    for(const at of [apron,side]){
      c.panel(ink,WOOD,at(-1,0,.72),at(1,0,.72),at(1,-.216,.72),at(-1,-.216,.72));
      c.panel(oak,WOOD,at(-1,-.216,.72),at(1,-.216,.72),at(1,-.216,.07),at(-1,-.216,.07));
    }
  }
  ridge(c,x,h+rise,z,spine*2,false);
}

function turret(c:Craft,b:Shop) {
  const {x,h,z,tile}=b;
  const at=(i:number,r:number,y:number):Point=>{
    const a=(i+.5)*Math.PI/4;
    return [x+r*Math.sin(a),h+y,z+r*Math.cos(a)];
  };
  for(let i=0;i<8;i++){
    const course=(hue:string,k:number,r:number,y:number,q:number,t:number)=>
      c.panel(hue,k,at(i,r,y),at(i+1,r,y),at(i+1,q,t),at(i,q,t));
    course(b.coat,STONE,2.05,1.2,2.05,5.44);
    course(ink,WOOD,2.05,5.44,2.34,5.65);
    course(trim,0,2.34,5.65,2.34,5.769);
    course(oak,WOOD,2.34,5.769,2.73,5.87);
    course('#184059',TILE,2.73,5.87,1.59,6.56);
    c.panel(tile,TILE,at(i,1.59,6.56),at(i+1,1.59,6.56),[x,h+8.721,z]);
    const p=(t:number,y:number,r:number):Point=>{
      const u=at(i,r,y),v=at(i+1,r,y);
      return [u[0]+t*(v[0]-u[0]),h+y,u[2]+t*(v[2]-u[2])];
    };
    c.panel(cedar,WOOD,p(.134,4.031,2.08),p(.866,4.031,2.08),p(.793,5.387,2.08),p(.207,5.387,2.08));
    c.panel(lamp,LAMP,p(.231,4.174,2.1),p(.769,4.174,2.1),p(.703,5.257,2.1),p(.297,5.257,2.1));
    c.panel(ink,WOOD,p(.45,4.116,2.13),p(.55,4.116,2.13),p(.55,5.271,2.13),p(.45,5.271,2.13));
    if(!c.compact)c.panel(trim,0,p(0,6.561,1.62),p(.087,6.561,1.62),[x,h+8.78,z]);
  }
  c.jewel(trim,x,h+8.73,z,.33);
}

function chimney(c:Craft,b:Shop,face:number) {
  const {x,h,w,d,z}=b;
  const u=x+w*.28,v=z-face*d*.19;
  c.box(brick,u,h+2.33,v,1.1,4.63,1.18,STONE);
  for(const s of sides){
    const p=(a:number,r:number,y:number):Point=>[u+a*r,h+y,v+s*(r+.036)];
    const q=(a:number,r:number,y:number):Point=>[u+s*r,h+y,v+a*(r+.036)];
    for(const at of [p,q]){
      c.panel(ink,STONE,at(-1,.55,4.453),at(1,.55,4.453),at(1,.683,4.65),at(-1,.683,4.65));
      c.panel('#db845a',STONE,at(-1,.683,4.65),at(1,.683,4.65),at(1,.647,5.064),at(-1,.647,5.064));
      c.panel('#ffd296',STONE,at(-1,.647,5.064),at(1,.647,5.064),at(1,.412,5.064),at(-1,.412,5.064));
      c.panel(ink,WOOD,at(-1,.412,5.064),at(1,.412,5.064),at(1,.412,4.65),at(-1,.412,4.65));
    }
  }
  c.panel('#261b28',WOOD,[u-.417,h+4.654,v-.45],[u+.417,h+4.654,v-.45],[u+.417,h+4.654,v+.45],[u-.417,h+4.654,v+.45]);
}

// The plinth and the overhanging floor timbers turn the corners without
// any top/bottom faces buried in the solid walls.
function bands(c:Craft,b:Shop) {
  const {x,z,w,h,d,trim:color}=b;
  for(const s of sides){
    const front=(a:number,y:number,r:number):Point=>[x+a*(w*.5+r),y,z+s*(d*.5+r)];
    const flank=(a:number,y:number,r:number):Point=>[x+s*(w*.5+r),y,z+a*(d*.5+r)];
    for(const at of [front,flank]){
      const strip=(hue:string,k:number,l:number,r:number,left:number,right:number)=>
        c.panel(hue,k,at(-1,l,left),at(1,l,left),at(1,r,right),at(-1,r,right));
      if(b.style!=='arcade'){
        strip('#84716f',STONE,0,.223,.153,.14);
        strip('#bb9d82',STONE,.223,.799,.14,.14);
        strip('#eac897',STONE,.799,.931,.14,.015);
      }
      for(const y of [4.38,h-.17,...(h>10?[7.6]:[])]){
        strip(ink,WOOD,y-.135,y+.067,.07,.17);
        strip(color,WOOD,y+.067,y+.187,.17,.182);
        strip(copper,WOOD,y+.187,y+.222,.182,.009);
      }
    }
  }
}

// Split knee braces support the large front overhangs. They sit above
// the walkable volume even on the two single-storey cottages.
function brace(c:Craft,b:Shop,x:number,z:number,f:number) {
  const y=b.h;
  const p=(s:number,v:number,d:number):Point=>[x+s*.13,y+v,z+d*f];
  for(const s of sides) {
    c.panel(oak,WOOD,p(s,-1.061,-.012),p(s,-.286,.733),p(s,-.161,.733),p(s,-.232,-.012));
    if(!c.compact)c.panel(trim,0,p(s*1.1,-.763,.258),p(s*1.1,-.277,.662),p(s*1.1,-.277,.527));
  }
  c.panel(cedar,WOOD,p(-1,-1.061,-.012),p(1,-1.061,-.012),p(1,-.286,.733),p(-1,-.286,.733));
  c.panel(b.trim,WOOD,p(-1,-.286,.733),p(1,-.286,.733),p(1,-.161,.733),p(-1,-.161,.733));
}

function frame(c:Craft,b:Shop,f:number) {
  const {x,z,w,d,h,style}=b;
  const upper=style==='arcade'?4.392:0,front=z+f*d*.5;
  const topRows=h>10?[6,9]:[(h+4.35)*.5];
  for(const s of sides){
    const flank=x+s*w*.5,wall=z+s*d*.5;
    for(const a of sides){
      const u=x+a*w*.185;
      c.box(oak,flank,(h+upper)*.5,z+a*(d*.5-.12),.33,h-upper,.42,WOOD);
      c.box(cedar,u,(h+4.35)*.5,wall,.211,h-4.35,.23,WOOD);
      const p=(t:number,v:number):Point=>[flank+s*.086,v,z+t*a];
      const stop=d*.245-1.09;
      const mirror=style==='hip'||style==='gable';
      for(const y of topRows) {
        casement(c,b,flank,y,z+a*d*.245,s,'side',a);
        const foot=mirror?0:stop;
        c.panel(oak,WOOD,p(foot,y-.97),p(foot,y-.645),p(stop-foot,y+.993),p(stop-foot,y+.668));
      }
      // Lower flank windows light the two alleys as well as the street.
      if(!upper)casement(c,b,flank,2.23,z+a*d*.24,s,'side',a);
      if(!c.compact) {
        const pt=(t:number,v:number):Point=>[u+a*t,v,wall+s*.089];
        c.panel(oak,WOOD,pt(0,h-1.307),pt(.813,h-.218),pt(.577,h-.218),pt(0,h-.947));
      }
    }
    for(const y of topRows)for(const j of [-1,0,1]){
      casement(c,b,x+j*w*.325,y,wall,s,s===f?'street':'rear',j);
    }
    if(!upper&&s!==f)for(const j of sides)casement(c,b,x+j*w*.24,2.15,wall,s,'rear',j);
    brace(c,b,x+s*(w*.5-.21),front,f);
  }
  for(const j of style==='hip'?[0]:sides)sillGarden(c,b,x+j*w*.325,topRows[0]-1.017,front,f);
}

// Sculpted loaves for the bakery; folded, bound bolts for the draper.
// Both occupy exactly the old shelf envelope. The back touches the wall.
function shelf(c:Craft,b:Shop,x:number,y:number,z:number,s:number,j:number) {
  const p=(u:number,v:number,d:number):Point=>[x-s*d,y+v,z+u];
  const tray=trade(b)==='bun';
  const hue=tray?j%2?'#d57838':'#f1ac47':[b.trim,trim,cream,'#bc3b61','#3cb1a2'][j%5];
  const top=tray?.466:.622, span=tray?.199:.341;
  const profile=(a:number,d:number)=>p(a*.364,.077,d);
  const crown=(a:number,d:number)=>p(a*span,top,d);
  c.panel(hue,FABRIC,profile(-1,.472),profile(1,.472),crown(1,.38),crown(-1,.38));
  for(const a of sides)c.panel(hue,FABRIC,profile(a,.472),profile(a,-.44),crown(a,-.44),crown(a,.38));
  c.panel(tray?'#ffce72':hue,FABRIC,crown(-1,.38),crown(1,.38),crown(1,-.44),crown(-1,-.44));
  if(tray) {
    for(const u of sides)c.panel(cream,FABRIC,p(.118*u,.289,.447),p(.072*u,.289,.447),
      p(.072*u+.07,.431,.403),p(.118*u+.07,.431,.403));
  } else {
    c.panel(trim,FABRIC,p(-.066,.077,.491),p(.066,.077,.491),p(.066,top,.399),p(-.066,top,.399));
    if(!c.compact)c.panel(trim,FABRIC,p(-.066,top+.015,.399),p(.066,top+.015,.399),
      p(.066,top+.015,-.438),p(-.066,top+.015,-.438));
  }
}

// Painted guild board, with the same loaf and bobbin motifs as the
// display stock. It hangs clear of the walk-through opening.
function guildBoard(c:Craft,b:Shop,f:number) {
  const p=(u:number,v:number,d:number):Point=>[b.x+u,4.081+v,b.z+f*(b.d*.5+d)];
  c.box(cedar,...p(0,0,.208),4.69,.723,.224,WOOD);
  c.panel(b.trim,WOOD,p(-2.22,-.287,.34),p(2.22,-.287,.34),p(2.22,.287,.34),p(-2.22,.287,.34));
  for(const s of sides){
    c.panel(trim,0,p(1.092*s,0,.356),p(1.902*s,.082,.356),p(2.137*s,0,.356),p(1.902*s,-.082,.356));
    if(!c.compact)for(const a of sides)c.panel(cream,0,p(1.211*s,.036*a,.361),p(1.43*s,.18*a,.361),
      p(1.754*s,.19*a,.361),p(1.523*s,.08*a,.361));
  }
  if(trade(b)==='bun') {
    for(const j of [-1,0,1]){
      const u=.533*j;
      c.panel(trim,FABRIC,p(u-.244,-.122,.371),p(u+.242,-.152,.371),p(u+.168,.194,.371),p(u-.168,.194,.371));
      c.panel(cream,FABRIC,p(u-.121,.198,.384),p(u-.009,.198,.384),p(u+.064,-.033,.384));
    }
  }else{
    for(const a of sides)c.panel(trim,0,p(-.68,.133*a,.364),p(.68,.133*a,.364),p(.68,.218*a,.364),p(-.68,.218*a,.364));
    c.panel('#fa8157',FABRIC,p(-.48,-.135,.375),p(.48,-.135,.375),p(.48,.133,.375),p(-.48,.133,.375));
    c.panel(cream,0,p(-.877,-.27,.386),p(-.64,-.27,.386),p(.896,.236,.386));
  }
}

function gallery(c:Craft,b:Shop,f:number) {
  const {x,z,w,d,trim:color,coat}=b;
  c.box(coat,x,2.21,z-f*(d*.5-.18),w,4.42,.36,STONE);
  guildBoard(c,b,f);
  for(const s of sides){
    const side=x+s*(w*.5-.18),rack=x+s*(w*.5-.87),post=x+s*(w*.5-.6),entry=z+f*(d*.5-.35);
    c.box(coat,side,2.21,z+f*.18,.36,4.42,d-.36,STONE);
    c.box(color,post,2.25,entry,.65,4.5,.65,WOOD);
    c.beam(oak,[post,3,entry],[x+s*(w*.5-2),4.37,entry],.29);
    if(!c.compact)for(const h of [.35,3.186])c.box(trim,post,h,entry,.716,.173,.716);
    c.box(ink,rack,.46,z,1.1,.92,d-3,WOOD);
    for(const level of [1,2]){
      c.box(oak,rack,level,z,1.1,.14,d-3,WOOD);
      for(let j=0;j<7;j++)shelf(c,b,rack,level,z+(j-3)*.93,s,j+level);
    }
    const cx=x+s*2.1;
    c.column(lamp,cx,3.76,z,.32,.76,LAMP);
    c.box(oak,cx,4.284,z,.077,.298,.077,WOOD);
    casement(c,b,x+s*2,2.24,z-f*(d*.5-.36),f,'inside',s);
  }
  const table=z-f*2.4;
  c.box(oak,x,.54,table,5,1.08,1.14,WOOD);
  c.box(color,x,1.13,table,5.3,.18,1.3,WOOD);
  c.box(trim,x,1.02,table,5.22,.11,1.23);
  for(let j=-2;j<=2;j++){
    const p=(u:number,y:number,d:number):Point=>[x+j*.935+u,y,table+f*d];
    c.panel(ink,WOOD,p(-.409,.083,.587),p(.409,.083,.587),p(.409,.903,.587),p(-.409,.903,.587));
    c.panel(color,WOOD,p(-.346,.156,.608),p(.346,.156,.608),p(.346,.83,.608),p(-.346,.83,.608));
    c.panel(trim,0,p(-.188,.49,.622),p(0,.229,.622),p(.188,.49,.622),p(0,.751,.622));
  }
  c.box('#ce6b56',x,.015,z+f*1.18,3.75,.03,4.4,FABRIC);
  for(const a of sides)c.box(trim,x+a*1.63,.034,z+f*1.18,.091,.015,4.3);
}

export function house(c:Craft,b:Shop){
  const {x,z,w,d,h,style,coat}=b;
  const f=z<0?1:-1,front=z+f*d*.5;
  const hollow=style==='arcade',sill=hollow?4.42:0;
  c.box(coat,x,(h+sill)*.5,z,w,h-sill,d);
  if(hollow)gallery(c,b,f);
  else storefront(c,b,front,f);
  bands(c,b);
  frame(c,b,f);
  if(style==='twin'){
    for(const s of sides)highRoof(c,b,x+s*w*.25,w*.5-.65,4.1);
  }else if(style==='gable')highRoof(c,b,x,w,4.95);
  else lowRoof(c,b,style==='hip'?2.64:3.88);
  if(style==='dormer'){
    for(const a of sides){
      const dx=x+a*w*.218,dz=front-f*1.03;
      c.box(coat,dx,h+1.11,dz,2.67,2.37,2.35);
      highRoof(c,{...b,z:dz,d:2.35,h:h+2.29},dx,2.67,1.47);
      casement(c,b,dx,h+1.19,dz+f*1.175,f,'gable');
    }
  }else if(style==='tower')turret(c,b);
  chimney(c,b,f);
}

import { LAMP, STONE, TILE, type Craft, type Point } from './marketCraft';
import { BOTH, facing, HOUSES, type Mansion } from './royalParcels';
import { amber, biscuit, chalk, copper, frame, gold, ink, lancet, lathe, pennon,
  pi, terminal, type Ward } from './royalCraft';
import { doorway, facadeWindows, residence, roseGlass, stonework, type Residence } from './royalJoinery';

interface Course { x:number; y:number; z:number; tint:string; material:number }

/** The two pitches overlap at a real projecting lip. The same section
 * drives the four planes, hip seams and gable infill, including their tips. */
function roofCourses(m:Residence) {
  const a=m.w*.5+.78,b=m.d*.5+.91,baron=m.style==='baron';
  const gable=m.style==='inn' || m.style==='attic';
  const ridge=gable?1:baron?.28:m.style==='guild'?.65:.43;
  const ring=(s:number,t:number,tint:string,material=TILE):Course=>({
    x:a*(ridge+(1-ridge)*s), y:m.h+t*m.rise, z:b*(baron?.28+.72*s:s), tint, material,
  });
  const middle=baron?.705:.46, lower=baron?.47:.497;
  const rows=[
    ring(1,0,m.deep), ring(.934,.04,m.lip), ring(.911,.068,gold,0),
    ring(lower,middle,m.glaze), ring(lower+.055,middle+.017,ink,0),
    ring(lower+.055,middle+.052,gold,0), ring(lower+.008,middle+.092,m.lip),
    ring(0,1,m.glaze),
  ];
  return {a,b,gable,rows};
}

function roofShell({body:c,detail:f,compact}:Ward,m:Residence) {
  const {x,z,h,w,d}=m,{a,b,gable,rows}=roofCourses(m);
  const peak=rows[rows.length-1];
  c.box(m.deep,x,h-.206,z,a*2,.412,b*2);
  c.box(chalk,x,h-.516,z,w+.79,.252,d+.79,STONE);
  c.box(gold,x,h-.305,z,a*2+.036,.123,b*2+.036);
  for(const s of BOTH)for(const side of [false,true]){
    const end=side&&gable;
    const at=(r:Course,u:number,offset=0):Point=>side
      ?[x+s*(r.x+offset),r.y,z+r.z*u]:[x+r.x*u,r.y,z+s*r.z];
    for(let i=1;i<rows.length;i++) {
      const lo=rows[i-1],hi=rows[i];
      // Triangular ends converge exactly at the ridge. Do not emit an
      // invisible zero-area second triangle there.
      c.panel(end?m.wall:hi.tint,end?STONE:hi.material,at(lo,-1),at(lo,1),at(hi,1),
        side && hi.z===0?undefined:at(hi,-1));
      if(end) {
        // The gable returns follow each projecting lap. Inset across the
        // width so the vertical part of a step still has a real bevel.
        for(const v of BOTH) {
          const edge=(r:Course,inset:number,off:number):Point=>
            [x+s*(r.x+off),r.y,z+v*Math.max(0,r.z-inset)];
          c.panel(chalk,STONE,edge(lo,.29,.04),edge(lo,0,.04),edge(hi,0,.04),
            hi.z===0?undefined:edge(hi,.29,.04));
          f.panel(gold,0,edge(lo,.147,.067),edge(lo,.043,.067),edge(hi,.043,.067),
            hi.z===0?undefined:edge(hi,.147,.067));
        }
      } else if(i!==5 && (!side || hi.z>0)){
        for(const v of BOTH){
          const seam=(r:Course,inset:number):Point=>{
            const p=at(r,v*(1-inset/(side?r.z:r.x)));
            p[1]+=.035;
            return p;
          };
          f.panel(gold,0,seam(lo,.014),seam(lo,.153),seam(hi,.153),seam(hi,.014));
        }
      }
      // Narrow raised ribs split only the two broad fields, leaving the
      // enamel band continuous around the corners and through the valleys.
      if(!end && (i===3 || i===7) && (!side || hi.z>0)){
        const divisions=compact?4:6;
        for(let k=1;k<divisions;k++) {
          const u=2*k/divisions-1;
          const rib=(r:Course,v:number):Point=>{
            const p=at(r,u+v/(side?r.z:r.x)); p[1]+=.044; return p;
          };
          const tint=k===divisions/2?gold:m.deep;
          f.panel(tint,0,rib(lo,-.047),rib(lo,.047),rib(hi,.047),rib(hi,-.047));
        }
      }
    }
    if(end){
      const angle=s*pi/2;
      roseGlass(c,m,x+s*(a+.016),h+.381*m.rise,z,angle,Math.min(1.67,m.rise*.279));
      for(const t of BOTH)lancet(f,x+s*a,h+.215,z+t*b*.495,angle,1.15,m.rise*.28,amber,false);
    }
  }
  if(m.style==='baron') {
    c.box(gold,x,peak.y,z,a*.613,.36,b*.613);
    c.box(m.deep,x,peak.y+.266,z,a*.517,.37,b*.517);
    c.jewel(m.glass,x,peak.y+.961,z,.521,1.13,.521,LAMP);
    f.box(gold,x,peak.y+.465,z,a*.561,.123,b*.561);
  } else {
    c.box(m.deep,x,peak.y,z,peak.x*2+.17,.287,.37);
    c.box(m.style==='forge'?copper:gold,x,peak.y+.182,z,peak.x*2+.283,.192,.246);
    for(const s of BOTH){
      const u=x+s*(peak.x-.173);
      lathe(c,u,z,4,[[0,peak.y+.14],[.207,peak.y+.429],[0,peak.y+.941]],gold);
      lathe(f,u,z,4,[[0,peak.y+.702],[.141,peak.y+.916],[0,peak.y+1.079]],m.glass,LAMP);
    }
  }
}

function rooftop({body:c,detail:f,compact}:Ward,m:Residence) {
  const {x,z,h,w,d,rise}=m;
  if(m.style==='guild'||m.style==='baron'){
    // Seat the corner belvedere above the lintels. Its glazed lantern
    // remains inside the roof probe, even on the narrow southern plots.
    const u=x+w*.37,v=z+facing(m)*(d*.5-1.015);
    lathe(c,u,v,8,[[.32,h-.67],[1.368,h-.048],[1.48,h+.173],[1.48,h+1.69]],m.wall,STONE);
    lathe(c,u,v,8,[[1.399,h-.054],[1.539,h+.051],[1.539,h+.212]],gold);
    for(let i=0;i<8;i++){
      const t=(i+.5)*pi/4;
      if(Math.cos(t)*facing(m)<0)continue;
      lancet(f,u+1.373*Math.sin(t),h+.224,v+1.373*Math.cos(t),t,.701,1.053,i%2?m.glass:amber,false);
    }
    terminal(c,u,v,h+1.73,1.82,Math.max(3,rise-1.4),m.glaze,8);
  }else{
    const u=x-w*.31,v=z-d*.151,top=h+rise+.89;
    c.box(biscuit,u,top-rise*.5,v,1.45,rise,1.36,STONE);
    c.box(m.deep,u,top,v,1.66,.41,1.58);
    f.box(gold,u,top-.188,v,1.747,.115,1.666);
    c.box(ink,u,top+.41,v,1.18,.59,.85,STONE);
    if(!compact)for(const s of BOTH){
      f.box(m.accent,u+s*.331,top+.615,v,.467,.681,.664,STONE);
      f.box(copper,u+s*.331,top+.939,v,.572,.163,.747);
    }
  }
}

function dormer(c:Craft,m:Residence,u:number,face:number) {
  const angle=face===1?0:pi,p=frame(m.x,m.z,angle);
  const h=m.h+.077,k=Math.min(3.77,m.rise*.641),sill=h+.573*k,peak=h+k;
  const d=m.d*.5+.22,back=d-3.18;
  c.box(m.wall,...p(u,(sill+h)/2,(d+back)/2),2.63,sill-h,d-back,STONE);
  for(const v of [d,back])c.panel(m.wall,STONE,p(u-1.315,sill,v),p(u+1.315,sill,v),p(u,peak,v));
  lancet(c,...p(u,h+.47,d),angle,1.54,sill-h-.409,m.glass,false);
  c.box(gold,...p(u,h+.89,d+.091),.083,.909,.117,0,0,angle);
  const overhang=1.603,edge=peak-(peak-sill)*overhang/1.315;
  for(const s of BOTH) {
    const start=p(u,peak,d+.364),end=p(u+s*overhang,edge,d+.364);
    c.panel(m.tile,TILE,start,end,p(u+s*overhang,edge,back-.19),p(u,peak,back-.19));
    c.panel(gold,0,start,end,p(u+s*overhang,edge-.154,d+.364),p(u,peak-.154,d+.364));
    c.panel(gold,0,start,end,p(u+s*overhang,edge+.035,d+.226),p(u,peak+.035,d+.226));
    c.panel(m.deep,0,p(u,peak+.102,d+.364),p(u,peak+.102,back-.19),
      p(u+s*.123,peak-.063,back-.19),p(u+s*.123,peak-.063,d+.364));
  }
}

// Tie the window bays into the projecting plinth and the soffit. Keep the
// post backs inside the wall, the string course proud of their shafts and
// the doorway, shutters and flower boxes clear on even the narrowest plot.
function bayPosts(c:Craft,m:Residence){
  const {w,d,h,x,z}=m;
  const door=m.style==='forge'?2.21:1.57;
  const inner=Math.min(w*.288,door+1.54)+.14,outer=w/2-.69;
  const jamb=(inner+outer-Math.min(2.61,outer-inner))*.5-.18;
  const doorstep=door+.85;
  const tall=h>9.3,top=h-.622;
  for(const front of [true,false]){
    const sign=front?facing(m):-facing(m);
    const p=frame(x,z+sign*d/2,sign===1?0:pi);
    const u=front?(jamb+doorstep)*.5:w*.145;
    const r=Math.min(.427,front?(jamb-doorstep)*.47:u-1.244);
    if(h>10){
      // An apron below the upper light. Its projecting drip meets the
      // existing sill, its ends rest on the posts, above the porch.
      const sill=h-4.27;
      const course=(y:number,v:number,Y:number,V:number,color:string,k=0)=>{
        c.panel(color,k,p(-u,sill-y,v),p(u,sill-y,v),p(u,sill-Y,V),p(-u,sill-Y,V));
      };
      course(.873,-.01,.537,.267,biscuit,STONE);
      course(.537,.267,.325,.267,m.deep);
      course(.325,.267,.254,.359,gold);
      course(.254,.359,.143,.359,chalk,STONE);
      course(.143,.359,.113,-.009,chalk,STONE);
      for(const s of BOTH){
        const end=(y:number,v:number)=>p(s*u,sill-y,v);
        c.panel(biscuit,STONE,end(.871,-.011),end(.536,.267),end(.144,.267),end(.114,-.01));
        c.panel(copper,0,end(.325,.267),end(.254,.359),end(.143,.359),end(.143,.267));
      }
    }
    for(const s of BOTH){
      const at=(offset:number,y:number,v:number)=>p(s*u+offset,y,v);
      // Splayed stone returns meet the face. The recessed field between
      // them carries the house colour into the cornice.
      for(const side of BOTH){
        c.panel(biscuit,STONE,at(side*r,1.018,-.016),at(side*r*.64,1.018,.121),
          at(side*r*.64,top,.121),at(side*r,top,-.016));
      }
      c.panel(m.accent,0,at(-r*.64,1.018,.121),at(r*.64,1.018,.121),
        at(r*.64,top,.121),at(-r*.64,top,.121));
      // The sloping bracket springs out of the post and returns beneath
      // the eaves. A contrasting chamfer catches low sun from either end.
      const shoulder=top-.978;
      const edge=(t:number,k:number)=>at(t*r*(.63+.65*k),shoulder+.976*k,.12+.219*k);
      c.panel(m.deep,0,edge(-1,0),edge(1,0),edge(1,1),edge(-1,1));
      for(const t of BOTH)
        c.panel(chalk,STONE,edge(t,0),edge(t,1),at(t*r*1.28,top,-.016));
      const toe=front&&!tall?.12:1.29;
      if(u-toe>.6){
        const low=top-(tall?2.91:2.21);
        const brace=(k:number,y:number,v:number)=>p(s*(u+(toe-u)*k),y,v);
        c.panel(m.glaze,0,brace(0,low,.108),brace(1,top-.298,.108),
          brace(1,top,.108),brace(0,low+.298,.108));
        for(const t of BOTH){
          const y=low+(t>0?.298:0),Y=top-(t>0?0:.298);
          c.panel(t<0?gold:biscuit,0,brace(0,y,.108),brace(1,Y,.108),
            brace(1,Y+t*.055,-.016),brace(0,y+t*.055,-.016));
        }
      }
      const knot=(t:number,k:number)=>at(r*.498*t,shoulder-.414+.312*k,k?.118:.204);
      for(const t of BOTH)c.panel(t>0?gold:copper,0,knot(-1,0),knot(0,t),knot(1,0));
    }
  }
}

export function buildResidence(ward:Ward,plot:Mansion,index:number) {
  const m=residence(plot),face=facing(m);
  stonework(ward,m);
  roofShell(ward,m);
  rooftop(ward,m);
  facadeWindows(ward,m,index);
  bayPosts(ward.detail,m);
  if(m.style!=='baron')for(const s of BOTH){
    // Move the east dormer to the other slope where the turret occupies
    // the front corner. Its local x also reverses when facing north.
    const side=m.style==='guild'&&s===1?-face:face;
    dormer(ward.detail,m,s*side*m.w*.27,side);
  }
  if(m.style==='guild'||m.style==='baron'){
    const front=m.z+face*m.d*.5;
    pennon(ward.detail,m.x-m.w*.191,m.h-.701,front+face*.23,1.149,3.62,face===1?0:pi,m.accent);
  }
  doorway(ward,m);
}

export function streets(ward:Ward,side:number,northern:boolean){
  for(const [index,m] of HOUSES.entries()){
    if(Math.sign(m.x)!==side || (m.z<0)!==northern)continue;
    buildResidence(ward,m,index);
  }
}

import * as THREE from 'three';
import { LANDING, PORCH_EDGE, stairLevel, type LodgeSite } from './lodgeSites';
import { SURFACE } from './painterly/lodgePaint';
import { dressLodge, turning, type JoineryFace } from './lodgeJoinery';

type Kind=(typeof SURFACE)[keyof typeof SURFACE];
type Point=[number,number,number];
const {timber,board,wall,brass,fabric,stone,stoneDark,paper,clay,bronze,map,leaf,shell,steel,opal}=SURFACE;
const unitBox=new THREE.BoxGeometry(1,1,1);
// BoxGeometry face order, in piece space. Only bury faces inside solid
// neighbours. The four sides of every board seam remain visible.
const right=1, left=2, topEnd=4, underside=8, frontEnd=16, backEnd=32;

// All the rooms in one village can share an indexed draw. Bake world
// positions once. Keep the room frame for light and the piece frame for
// each slat, including open doors rotated at right angles to the lintel.
export function furnishLodge(a:LodgeSite) {
  const steps = assembleLodge(a);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

export function* assembleLodge(a:LodgeSite): Generator<void, THREE.BufferGeometry> {
  const {half:w,d,top,floor,lake,counter:k,use}=a;
  const dyes=use==='forge'?['#6f3340','#984831']:use==='companions'?['#266869','#317556']:['#344884','#307d86'];
  const colors=['#a0613c','#77412c','#fff0ce','#efbe72',dyes[a.sector==='sector-arch'?1:0],
    '#dac7ab','#8c7266','#ffdc8a','#459294','#6d4230','#ffe7ae','#61b97a','#fff1c8','#547397','#89f6fc'].map(c=>new THREE.Color(c));
  const h=top-floor, {door,lintel,porch}=a;
  const lift=lintel-2.63;
  // Store each vertex once, at final precision. Default rooms fit one allocation.
  let capacity = 16384, vertexCount = 0;
  const channel = (n: number) => new THREE.BufferAttribute(new Float32Array(capacity * n), n);
  const pos = channel(3), norm = channel(3), local = channel(3);
  const uv = channel(2), ink = channel(4), plan = channel(3);
  const channels = {position: pos, normal: norm, room: local, grain: uv, ink, plan};
  const indices: number[] = [];
  const reserve=(count:number)=>{
    if (vertexCount + count > capacity) {
      capacity = Math.max(capacity * 2, vertexCount + count);
      for (const attr of Object.values(channels)) {
        const grown = new Float32Array(capacity * attr.itemSize);
        grown.set(attr.array);
        attr.array = grown;
      }
    }
  };
  const place=(m:Kind,g:THREE.BufferGeometry,u:number,y:number,v:number,roll=0,angle=0,tone?:THREE.Color,
               sx=1,sy=1,sz=1,buried=0)=>{
    const p=g.attributes.position,n=g.attributes.normal,base=vertexCount;
    reserve(p.count);
    const ct=Math.cos(roll),st=Math.sin(roll),ca=Math.cos(angle),sa=Math.sin(angle);
    const tint=colors[m],r=tint.r*(tone?.r??1),green=tint.g*(tone?.g??1),b=tint.b*(tone?.b??1);
    const seed=.48*Math.sin(u*85+y*3+v*67);
    for(let i=0;i<p.count;i++){
      if (buried && (buried & (1 << (i >> 2)))) continue;
      const px=p.getX(i)*sx,py=p.getY(i)*sy,pz=p.getZ(i)*sz;
      const rx=ct*px-st*py;
      const x=u+ca*rx+sa*pz,z=v+ca*pz-sa*rx,up=y+st*px+ct*py;
      pos.setXYZ(vertexCount,a.x+a.c*x+a.s*z,floor+up,a.z+a.c*z-a.s*x);
      local.setXYZ(vertexCount,x,up,z);
      const nx=ct*n.getX(i)-st*n.getY(i),nz=n.getZ(i),ny=st*n.getX(i)+ct*n.getY(i);
      const lx=ca*nx+sa*nz,lz=ca*nz-sa*nx;
      norm.setXYZ(vertexCount,a.c*lx+a.s*lz,ny,a.c*lz-a.s*lx);
      // Only the unit boxes are rescaled. The normals stay axis aligned
      // in piece space and need no inverse-transpose for the scale.
      if(sx>=sy&&sx>=sz)uv.setXY(vertexCount,px,py+pz+seed);
      else if(sy>=sz)uv.setXY(vertexCount,py,px+pz+seed);
      else uv.setXY(vertexCount,pz,px+py+seed);
      ink.setXYZW(vertexCount,r,green,b,m);
      plan.setXYZ(vertexCount,w,d,a.yaw);
      ++vertexCount;
    }
    if(buried)for(let j=base;j<vertexCount;j+=4)indices.push(j,j+2,j+1,j+2,j+3,j+1);
    else if(g.index)for(const i of g.index.array)indices.push(base+i);
    else for(let i=0;i<p.count;i++)indices.push(base+i);
    if(g!==unitBox)g.dispose();
  };
  const part=(m:Kind,u:number,y:number,v:number,wide:number,tall:number,deep:number,
               roll=0,angle=0,tone?:THREE.Color,buried=0)=>{
    place(m,unitBox,u,y,v,roll,angle,tone,wide,tall,deep,buried);
  };
  // Cut contours and folded panels use the same indexed draw, wood grain
  // and world-space lighting as the original beams. Winding faces the room.
  const face:JoineryFace=(finish,points)=>{
    const [p,q,r]=points;
    const ux=q[0]-p[0],uy=q[1]-p[1],uz=q[2]-p[2];
    const vx=r[0]-p[0],vy=r[1]-p[1],vz=r[2]-p[2];
    const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
    const inv=1/Math.sqrt(nx*nx+ny*ny+nz*nz);
    const j=vertexCount, [kind,tint]=finish;
    reserve(points.length);
    for(const [x,y,z] of points) {
      pos.setXYZ(vertexCount,a.x+a.c*x+a.s*z,floor+y,a.z+a.c*z-a.s*x);
      local.setXYZ(vertexCount,x,y,z);
      norm.setXYZ(vertexCount,(a.c*nx+a.s*nz)*inv,ny*inv,(a.c*nz-a.s*nx)*inv);
      uv.setXY(vertexCount,x+z,y+.31*z);
      ink.setXYZW(vertexCount,tint.r,tint.g,tint.b,kind);
      plan.setXYZ(vertexCount,w,d,a.yaw);
      ++vertexCount;
    }
    indices.push(j,j+1,j+2);
    if(points.length===4)indices.push(j,j+2,j+3);
  };
  // Closed silhouettes in a few planes. Use the painted ribs for the wide
  // face and a real rim wherever a vessel, seed or light meets open air.
  const turned=(m:Kind,x:number,y:number,z:number,top:number,base:number,height:number,sides=8,
                tone?:THREE.Color)=>{
    place(m,turning(top,base,height,sides),x,y,z,0,Math.PI/sides,tone);
  };
  // Reverse the profile for a vessel whose top cap lies wholly inside
  // its lid. Rotation about Z preserves the corner set for odd rings too.
  const underLid=(top:number,base:number,height:number,n:number)=>
    turning(base,top,height,n,true).rotateZ(Math.PI);
  function* spray(x:number,y:number,z:number,scale:number) {
    const shadow=new THREE.Color(.48,.68,.61);
    for(let i=0;i<8;i++){
      yield;
      const a=i*2.4,b=.37+i*.134,t=scale*(.22+.04*(i%3));
      const g=new THREE.OctahedronGeometry(1).scale(.082*scale,t,.034*scale);
      const r=.75*t*Math.sin(b);
      place(leaf,g,x-r*Math.cos(a),y+t*.78*Math.cos(b),z+r*Math.sin(a),b,a,i%2?undefined:shadow);
    }
  };
  const coat=lake?timber:wall;
  const frame=lake?timber:board;
  const dark=new THREE.Color(.56,.50,.46);
  const honey=new THREE.Color(1.23,1.03,.74);
  const shutters=new THREE.Color(lake?'#36727a':use==='forge'?'#9a4939':use==='routes'?'#356386':'#337565');
  const cedar=new THREE.Color('#a65a36'),oxblood=new THREE.Color('#74402e');
  const copper=new THREE.Color('#d68a44');
  // Salt-darkened skirting and pale ash shelves pick up the cool window
  // light in the boathouse while retaining the existing timber grain.
  const skirting=lake?new THREE.Color(.53,.72,.91):undefined;
  const ash=lake?new THREE.Color(1.19,1.49,1.62):undefined;
  // The four bevels share a buried foot. This works on a post, a shutter,
  // or the spine of a ledger, with the same outward winding in each frame.
  const rivet=(point:(u:number,y:number,d:number)=>Point,r:number,rise:number,m:Kind=brass)=>{
    const tip=point(0,0,rise);
    const edge=[point(r,0,0),point(0,r,0),point(-r,0,0),point(0,-r,0)];
    for(let i=0;i<4;i++)face([m,colors[m]],[edge[i],edge[(i+1)%4],tip]);
  };
  // Face the exposed sideboards with overlapped, split cedar. The groove
  // returns into the backing so its end grain closes under the cap.
  const panels=(s:number,start:number,end:number)=>{
    const panel=(along:number,y:number,depth:number):Point=>[s*(w-depth),y,s*along];
    const pieces=Math.max(2,Math.round((end-start)/.67));
    for(let j=0;j<pieces;j++){
      const a=start+(end-start)*j/pieces,b=start+(end-start)*(j+1)/pieces;
      const stem=panel(a,.063,.294),head=panel(a,.935,.294);
      const toe=panel(a+.056,.063,.316),lip=panel(a+.056,.935,.316);
      face([board,oxblood],[stem,toe,lip,head]);
      face([timber,j%2?cedar:colors[timber]],[toe,panel(b,.063,.294),panel(b,.935,.294),lip]);
    }
  };
  const ledger=(u:number,s:number,v:number,height:number)=>{
    const spine=(z:number,y:number,out:number):Point=>[u-s*out,y,v+s*z];
    for(const y of [.902,.797+height]){
      const a=spine(-.059,y-.014,.129),b=spine(.059,y-.014,.129);
      const c=spine(.059,y+.014,.129),d=spine(-.059,y+.014,.129);
      const l=spine(-.059,y,.141),r=spine(.059,y,.141);
      face([brass,copper],[a,b,r,l]);
      face([brass,colors[brass]],[l,r,c,d]);
      face([brass,copper],[a,l,d]);
      face([brass,copper],[b,c,r]);
    }
    rivet((z,y,o)=>spine(z,.837+height*.56+y,.129+o),.047,.012,stone);
  };
  const pot=(x:number,z:number)=>{
    const y=1.474;
    // The bottom lies inside the sill. A clay rim holds a fan of leaves,
    // varying in height with the shop rather than repeating the nursery.
    const rim=(j:number,t:number,r:number):Point=>[x+r*Math.sin(j*Math.PI/3),y+t,z+r*Math.cos(j*Math.PI/3)];
    for(let j=0;j<6;j++){
      face([clay,j%2?shutters:colors[clay]],[rim(j,0,.068),rim(j+1,0,.068),rim(j+1,.167,.102),rim(j,.167,.102)]);
      if(j>0&&j<5)face([board,oxblood],[rim(0,.167,.102),rim(j,.167,.102),rim(j+1,.167,.102)]);
      const shoot:Point=rim(j,.314+.063*Math.sin(j*1.53+x),.113);
      face([leaf,colors[leaf]],[rim(j,.164,.031),rim(j+1,.164,.047),shoot]);
    }
  };
  const bottom=Math.min(-1.06,a.low-floor-.52,a.apron-floor-.90);
  if(!lake){
    // A coarser terrain triangle can fall below the analytic corner sample.
    // Extend only the core into the bank, keeping all four courses in place.
    const bed=Math.min(bottom,a.low-floor-.90);
    part(stoneDark,0,(bed-.24)/2,0,w*2+.34,-bed-.24,2*d+.34);
    // The downhill plinth can stand over four metres clear of the slope.
    // Bed staggered courses into the existing core, closing the exposed
    // returns at each corner. All the cut stone stays inside the footing.
    const shades=['#927768','#9a806e','#826e69','#887065'].map(c=>new THREE.Color(c));
    const span=w+.161, pitch=(-.32-bottom)/4;
    const back=(u:number,y:number,depth:number):Point=>[-u,y,-d-depth];
    for(let j=0;j<4;j++){
      yield;
      const low=bottom+pitch*j,lip=low+.067,high=low+pitch;
      const edge=(i:number)=>span*(-1+.4*i)+(i===0||i===5?0:(j%2?.312:-.312));
      face([stoneDark,shades[2]],[back(-span,low,.169),back(span,low,.169),
        back(span,lip,.238),back(-span,lip,.238)]);
      for(let i=0;i<5;i++){
        const l=edge(i)+(i?.009:0),r=edge(i+1)-(i<4?.009:0);
        face([stoneDark,shades[(i+3*j)%4]],[back(l,lip,.238),back(r,lip,.238),
          back(r,high,.169),back(l,high,.169)]);
      }
      for(const s of [-1,1]){
        const x=s*span;
        face([stoneDark,shades[2]],[back(x,s>0?low:high,.169),
          back(x,s>0?high:low,.169),back(x,lip,.238)]);
      }
    }
    face([stone,shades[1]],[back(-span,-.32,.169),back(span,-.32,.169),
      back(span,-.24,.22),back(-span,-.24,.22)]);
  }
  // End grain at the threshold and a continuous foundation under each tread.
  const tread=a.stairRun/a.steps;
  for(let i=0;i<=a.steps;i++){
    yield;
    const len=i?tread:LANDING+.08;
    const v=d+(i?LANDING+(i-.5)*tread:LANDING/2-.04);
    const surface=i?-(i-1)*a.rise-a.rise*.48:0;
    const base=surface-bottom+.1;
    // Reuse the buried undersides' budget for the exposed stone runout.
    part(stoneDark,0,surface-base/2-.07,v,porch*2-.10,base,len-.003,
      0,0,undefined,a.runout?underside:0);
    for(const s of [-1,1])part(stone,s*porch*.5,surface-.045,v,
      porch-.014,.09,len-.008,0,0,i%2?undefined:honey);
  }

  if(a.runout){
    // Lap the two dressed stones under the bottom tread. Only the downhill
    // part emerges through the bank. Its returns close both exposed sides.
    const toe=(u:number,t:number,base=false):Point=>{
      const v=a.foot+t;
      return [u,base?bottom:stairLevel(a,v)-floor,v];
    };
    const l=-.032,r=a.runout;
    for(const [left,right] of [[-porch,0],[0,porch]]){
      face([stone,colors[stone]],[toe(left,l),toe(left,r),toe(right,r),toe(right,l)]);
    }
    for(const s of [-1,1]){
      const u=s*porch,start=s<0?l:r,end=s<0?r:l;
      face([stoneDark,colors[stoneDark]],[toe(u,start),toe(u,start,true),toe(u,end,true),toe(u,end)]);
    }
  }
  if(lake){
    // A sloping oak stringer locks into both newels. Brass wraps the
    // mortises and two sheltered lanterns mark the turn onto the landing.
    const drop=floor-a.apron, run=a.stairRun;
    const slope=-Math.atan2(drop,run),len=Math.hypot(drop,run);
    for(const s of [-1,1]){
      yield;
      const u=s*PORCH_EDGE, start=d+LANDING;
      for(const [m,height,thick,depth] of [
        [board,-.08,.26,.17],[timber,.87,.13,.15],[brass,.787,.034,.13],
      ] as const){
        part(m,u,height-drop/2,start+run/2,len,thick,depth,slope,-Math.PI/2);
        part(m,u,height,d+LANDING/2,depth,thick,LANDING+.02);
      }
      for(let i=0;i<=8;i++){
        yield;
        const v=start+run*i/8,y=-drop*i/8;
        if(i%4){
          part(board,u,y+.385,v,.07,.89,.075);
          part(brass,u,y+.56,v,.091,.068,.098);
          continue;
        }
        const b=bottom-.02;
        part(stoneDark,u,(b+y)/2,v,.25,y-b,.25);
        part(stone,u,y+.044,v,.30,.19,.30);
        part(timber,u,y+.535,v,.19,.90,.19);
        part(brass,u,y+.204,v,.214,.075,.214);
        part(brass,u,y+.973,v,.245,.069,.245);
        part(board,u,y+1.035,v,.257,.064,.257);
        if(!i){
          part(paper,u,1.20,v,.162,.29,.162);
          for(const dx of [-.09,.09])for(const dz of [-.09,.09])
            part(brass,u+dx,1.20,v+dz,.024,.275,.024);
          yield;
          place(board,turning(.065,.205,.13,4),u,1.39,v,0,Math.PI/4);
          yield;
          place(brass,new THREE.SphereGeometry(.053,8,5),u,1.47,v);
          turned(bronze,u,1.526,v,.012,.052,.073,5);
        }
      }
    }
  }

  yield;
  part(coat,0,h/2-.1,-d+.11,w*2,h+.20,.22);
  // A continuous copper-edged transom sits just above the fan. The two
  // side bays use a locally framed cut landscape, with the shore picked
  // out in the shop's colour. Relief stays within the rear 24 cm wall.
  const railY=Math.min(h-.32,3.945);
  const rear=(u:number,y:number,depth:number):Point=>[u,y,-d+depth];
  const rail=(m:Kind,tint:THREE.Color,low:number,high:number,a:number,b:number)=>{
    const x=w-.283;
    face([m,tint],[rear(-x,railY+low,a),rear(x,railY+low,a),
      rear(x,railY+high,b),rear(-x,railY+high,b)]);
  };
  rail(board,oxblood,0,.049,.219,.238);
  rail(brass,copper,.049,.075,.238,.238);
  rail(timber,cedar,.075,.118,.238,.219);
  if(lake)rail(brass,colors[brass],.011,.025,.226,.233);
  const sky=new THREE.Color(lake?'#80a4a4':use==='forge'?'#d29965':'#e5bb80');
  const ridge=new THREE.Color(lake?'#44767e':'#4d7272');
  const shadow=new THREE.Color(lake?'#234d5b':'#49526b');
  const mist=new THREE.Color(lake?'#acccb2':'#ffe8ac');
  for(const s of [-1,1]){
    yield;
    const x=2.163*s;
    for(const t of [-1,1]){
      const l=x+Math.min(t,0)*.083,r=x+Math.max(t,0)*.083;
      const a=t<0?.219:.238,b=t<0?.238:.219;
      face([board,t<0?oxblood:cedar],[rear(l,.994,a),rear(r,.994,b),rear(r,h-.157,b),rear(l,h-.157,a)]);
    }
    const span=(w-2.69)*.5;
    const p=(u:number,v:number,z:number)=>rear(s*(2.298+span)+u*span,1.094+v*(railY-1.16),z);
    const panel=(m:Kind,tint:THREE.Color,width:number,y:number,t:number,z:number)=>{
      face([m,tint],[p(-width,y,z),p(width,y,z),p(width,t,z),p(-width,t,z)]);
    };
    panel(board,oxblood,1,0,.775,.222);
    face([board,oxblood],[p(-1,.775,.222),p(1,.775,.222),p(0,1,.222)]);
    panel(fabric,sky,.843,.093,.707,.225);
    face([fabric,sky],[p(-.843,.707,.225),p(.843,.707,.225),p(0,.895,.225)]);
    // Each facet is a separate inlay, with a common horizon and different
    // peaks on the two sides of the counter.
    face([fabric,ridge],[p(-.842,.238,.228),p(.577,.238,.228),p(-.353,.62+s*.116,.228)]);
    face([fabric,shadow],[p(-.48,.238,.231),p(.842,.238,.231),p(.383,.59-s*.09,.231)]);
    panel(board,shutters,.844,.093,.244,.232);
    const u=.397*s;
    face([brass,mist],[p(u-.148,.646,.234),p(u,.558,.234),p(u+.148,.646,.234),p(u,.734,.234)]);
    for(const side of [-1,1]){
      const l=side<0?-1:.846,r=side<0?-.846:1;
      const a=side<0?.219:.236,b=side<0?.236:.219;
      face([timber,cedar],[p(l,0,a),p(r,0,b),p(r,.771,b),p(l,.771,a)]);
      face([brass,copper],[p(Math.min(0,side),side<0?.741:.961,.231),
        p(Math.max(0,side),side<0?.961:.741,.231),p(Math.max(0,side),side<0?1:.78,.223),
        p(Math.min(0,side),side<0?.78:1,.223)]);
    }
    face([timber,cedar],[p(-1,0,.219),p(1,0,.219),p(1,.095,.238),p(-1,.095,.238)]);
  }
  part(coat,0,(h+lintel)/2,d-.11,door*2,h-lintel,.22);
  part(frame,0,lintel+.05,d,door*2+.45,.20,.45);
  for(const s of [-1,1]){
    yield;
    const outer=s>0?right:left;
    // Both side-wall ends enter the solid front and rear walls by 2 cm.
    const embedded=frontEnd|backEnd;
    part(coat,s*(w-.11),h/2-.1,0,.22,h+.20,2*d-.40,0,0,undefined,embedded);
    part(coat,s*(w+door)/2,h/2-.1,d-.11,w-door,h+.20,.22);
    part(frame,s*(door+.10),1.33+lift*.5,d-.05,.20,2.73+lift,.53);
    // Twin leaves open inward along the jambs with separate strap hinges.
    for(let n=0;n<5;n++)part(timber,s*(door+.07),1.24+lift*.5,d-.29-.184*n,
      .177,2.42+lift,.103,0,Math.PI/2,n%2?dark:undefined);
    for(const y of [.39,1.99+lift])part(brass,s*door,y,d-.65,.067,.087,.85);
    part(brass,s*(door-.04),1.14,d-.98,.11,.20,.105);
    part(frame,s*(w-.225),.20,0,.17,.40,d*2-.40,0,0,undefined,outer|embedded);
    part(frame,s*(w-.225),h-.12,0,.24,.30,d*2-.40,0,0,undefined,outer);
    for(const v of [-d+.3, -1.87, 1.62, d-.32]){
      yield;
      part(board,s*(w-.23),h/2,v,.27,h,.225,0,0,undefined,outer|topEnd);
      // The lower end lands in the upright. The upper end seats in the
      // cross tie on this very frame, including the two gable frames.
      part(frame,s*(w-.644),h-.44,v,1.08,.154,.178,-s*.695);
      if(s===1)part(timber,0,h-.104,v,2*w-.44,.222,.215,0,0,undefined,v< -d+.31?0:topEnd|left|right);
      part(bronze,s*(w-.37),h-.747,v,.063,.204,.225);
      rivet((z,y,o)=>[s*(w-.4-o),h-.747+y,v+s*z],.062,.035);
    }
    // Scarf joints in the dado and a darker strip immediately under the cap.
    yield;
    if(s===1)part(board,0,.48,-d+.238,2*w-.48,.91,.044,0,0,dark);
    part(timber,s*(w-.26),.48,0,.072,.91,2*d-.4,0,0,skirting);
    panels(s,-d+.48,-2.02);
    panels(s,1.87,d-.48);
    // The V-shaped knee braces follow the two clear bays on either side
    // of each bookcase. The lakeside boathouse also has a lapstrake lining.
    for(const sign of [-1,1]){
      yield;
      const start=sign<0?-d+.385:1.72,end=sign<0?-1.976:d-.41;
      const v=(start+end)*.5,span=(end-start)*.5;
      const bay=(u:number,y:number,depth:number):Point=>[s*(w-depth),y,v+s*u];
      if(lake) {
        for(let i=0;i<5;i++){
          const y=1.015+(h-1.259)*i/5;
          const high=y+(h-1.259)/5;
          face([timber,i%2?cedar:oxblood],[bay(-span,y,.232),bay(span,y,.232),
            bay(span,high,.221),bay(-span,high,.221)]);
        }
        rivet((x,y,o)=>bay(x,1.348+y,.244+o),.068,.005);
      }
      for(const t of [-1,1]){
        const l=t<0?-.09:0,r=t<0?0:.09;
        const a=t<0?.219:.247,b=t<0?.247:.219;
        face([board,t<0?oxblood:cedar],[bay(l,1.015,a),bay(r,1.015,b),bay(r,h-.18,b),bay(l,h-.18,a)]);
        const y=h-.44,low=Math.min(h-.996,2.427);
        const [x1,x2]=t<0?[-span,0]:[0,span];
        const [y1,y2]=t<0?[y,low]:[low,y];
        face([board,shutters],[bay(x1,y1,.246),bay(x2,y2,.246),
          bay(x2,y2+.138,.221),bay(x1,y1+.138,.221)]);
      }
    }
    part(timber,s*(w-.28),.977,0,.132,.086,2*d-.34,0,0,skirting);
    if(s===1)part(timber,0,.976,-d+.271,2*w-.43,.089,.132,0,0,skirting);
    // Occupied windows with lintel, muntins, two shutters and a sill.
    const windowX=s*a.windowX;
    for(const face of lake?[1,-1]:[-1]){
      yield;
      const front=d+(face>0?.03:-.24);
      const inner=face>0?backEnd:frontEnd;
      part(frame,windowX,1.98,front,1.13,1.34,.11,0,0,undefined,inner);
      part(paper,windowX,1.98,front+face*.07,.88,1.11,.068,0,0,undefined,inner);
      for(const cross of [-1,1])part(frame,windowX+.19*cross,1.98,front+face*.124,.049,1.12,.04);
      part(frame,windowX,2.08,front+face*.119,.92,.062,.048);
      if(face>0)for(const cross of [-1,1]){
        rivet((x,y,o)=>[windowX+.19*cross+x,2.08+y,front+.141+o],.047,.032);
      }
      part(frame,windowX,1.34,front+face*.10,1.29,.11,.32);
    }
  }

  // A scalloped valance over the lintel carries the same dye as the
  // inside banners. Leave the centre clear for the swinging sign.
  if(!lake)for(const s of [-1,1]){
    yield;
    const z=d+1.297;
    part(fabric,s*1.095,2.57+lift,z,1.48,.285,.032);
    part(brass,s*1.095,2.65+lift,z+.021,1.47,.026,.021);
    for(let i=0;i<4;i++){
      yield;
      const x=s*(.542+.367*i);
      place(fabric,turning(.186,.186,.034,8).rotateX(Math.PI/2),x,2.47+lift,z);
      part(brass,x,2.433+lift,z+.023,.081,.081,.021,.785);
    }
    yield;
    const x=s*a.windowX;
    // Chamfer the two coloured shutter leaves over the sawn backing.
    // The ironwork on the inward face belongs to dressLodge below.
    for(const edge of [-1,1]) {
      const hinge=x+edge*.61;
      const blade=(u:number,y:number,depth:number):Point=>[hinge+u,y,d+depth];
      const rail=[[-.112,.131],[-.079,.196],[.079,.196],[.112,.131]];
      for(let j=0;j<3;j++){
        const [l,p]=rail[j],[r,q]=rail[j+1];
        face([board,j===1?shutters:cedar],[blade(l,1.622,p),blade(r,1.622,q),blade(r,2.389,q),blade(l,2.389,p)]);
      }
      const cap=(j:number,y:number)=>blade(rail[j][0],y,rail[j][1]);
      face([timber,cedar],[cap(0,2.389),cap(1,2.389),cap(2,2.389),cap(3,2.389)]);
      face([board,oxblood],[cap(3,1.622),cap(2,1.622),cap(1,1.622),cap(0,1.622)]);
      for(const y of [1.739,2.272])rivet((u,h,o)=>blade(u,y+h,.195+o),.054,.028);
    }
    part(board,x,1.423,d+.31,.96,.105,.21);
    for(const t of [-1,1])part(bronze,x+t*.31,1.362,d+.20,.08,.14,.29);
    if(use==='companions'){
      part(timber,x,1.58,d+.31,.871,.225,.196);
      part(brass,x,1.66,d+.313,.906,.037,.216);
      for(const j of [-1,0,1]) yield* spray(x+j*.274,1.68,d+.3,.63);
    }else pot(x+s*.211,d+.292);
  }
  // Grounding shadows and alternating end joints are part of the planks.
  const length=2*d-.42;
  const count=Math.round(length/.42);
  const width=(2*w-.42);
  for(let i=0;i<count;i++){
    yield;
    const seam=(.18*Math.sin(1.4*i)+.49)*width;
    for(const side of [-1,1]){
      const span=side===1?width-seam:seam;
      const tone=1-.13*Math.abs((i+.5)/count*2-1)+.077*Math.cos(i*7.97+side);
      part(timber,side*(width-span)/2,-.042,((i+.5)/count-.5)*length,span-.012,.084,
        length/count-.012,0,0,new THREE.Color(tone,tone*.94,tone*.89),
        underside|(side>0?right:left)|(i===0?backEnd:0));
    }
  }
  part(timber,0,-.102,0,w*2-.36,.058,2*d-.38,0,0,dark);
  part(fabric,0,.009,1.02,1.8,.015,2*d-2.75);
  for(const s of [-1,1]){
    yield;
    part(brass,s*.786,.020,1.02,.037,.009,2*d-2.92);
    // Two banks of cubbies, with a group of bound ledgers or ceramic jars.
    const u=s*(w-.39);
    const rear=s>0?right:left;
    for(const v of [-1.85,-.55,.97])part(timber,u,.94,v,.43,1.83,.09,0,0,undefined,rear);
    for(const y of [.20,.80,1.34,1.90])part(timber,u,y,-.44,.44,.085,2.92,0,0,ash,rear);
    for(let i=0;i<7;i++){
      yield;
      const height=.28+.055*(i%4);
      const v=-1.66+i*.137;
      part(i%3===0?board:i%2?fabric:clay,u,.847+height/2,v,.26,height,.122);
      ledger(u,s,v,height);
    }
    for(const v of [-.12,.35,.74]){
      yield;
      place(clay,underLid(.114,.142,.27,9),u,1.52,v);
      yield;
      place(brass,turning(.132,.13,.064,9),u,1.68,v);
    }
  }
  yield;
  part(timber,0,h-.107,-.65,2*w-.44,.226,.186,0,0,undefined,topEnd|left|right);
  part(timber,0,h+.016,0,2*w-.39,.09,2*d-.39,0,0,dark);
  // Back counter. The emblem is repeated under the exterior awning so it
  // can be read from the lane before stepping inside.
  yield;
  part(timber,0,.48,k,2.83,.94,.78,0,0,undefined,topEnd);
  part(board,0,.97,k,2.98,.13,.91);
  part(brass,0,.88,k+.411,2.88,.05,.06,0,0,undefined,topEnd);
  for(const u of [-1.37,-.64,.64,1.37])part(frame,u,.48,k+.39,.085,.87,.08,0,0,honey,backEnd|topEnd);
  part(fabric,0,.52,k+.438,1.06,.68,.04);
  part(board,0,.094,k+.39,2.82,.115,.10,0,0,undefined,backEnd);
  for(const s of [-1,1]){
    const x=s*1.003;
    for(const y of [.312,.646]){
      yield;
      part(board,x,y,k+.406,.606,.31,.045,0,0,dark,backEnd);
      part(timber,x,y,k+.439,.55,.251,.046,0,0,undefined,backEnd);
      part(bronze,x,y+.025,k+.468,.18,.081,.025,0,0,undefined,backEnd);
      yield;
      place(brass,new THREE.TorusGeometry(.061,.013,4,10),x,y-.042,k+.49);
    }
    part(brass,s*.477,.52,k+.465,.019,.69,.015);
    for(const y of [.146,.851])part(brass,s*1.378,y,k+.437,.096,.057,.017);
  }
  yield;
  part(timber,0,1.49,-d+.237,3.19,1.84,.12,0,0,undefined,backEnd);
  part(fabric,0,1.49,-d+.319,2.98,1.64,.056,0,0,undefined,backEnd);
  for(const s of [-1,1]){
    yield;
    const u=1.92*s,z=-d+.577;
    part(board,u,2.30,-d+.448,.14,.139,.46);
    part(bronze,u,2.085,z,.062,.414,.062,0,0,undefined,topEnd);
    place(brass,underLid(.051,.051,.08,8),u,2.205,z,0,Math.PI/8);
    // Both cut edges tuck inside the opaque bronze caps. The folded
    // octagon catches the room light along the middle of the paper.
    const pane=(j:number,y:number,r:number):Point=>[
      u+r*Math.sin((j+.5)*Math.PI/4),y,z+r*Math.cos((j+.5)*Math.PI/4)];
    for(let j=0;j<8;j++){
      const l=pane(j,1.712,.169),r=pane(j+1,1.712,.169);
      face([paper,colors[paper]],[pane(j,1.555,.132),pane(j+1,1.555,.132),r,l]);
      face([paper,colors[paper]],[l,r,pane(j+1,1.915,.145),pane(j,1.915,.145)]);
    }
    for(const y of [1.532,1.924]){
      yield;
      turned(bronze,u,y,z,.211,.211,.073);
      turned(brass,u,y,z,.215,.215,.021);
    }
    for(const side of [-1,1])for(const turn of [-1,1]){
      part(bronze,u+.116*side,1.739,z+.116*turn,.032,.372,.032,0,.785,undefined,topEnd|underside);
    }
    for(const side of [-1,1]){
      rivet((x,y,o)=>[u+side*(.144+o),1.712+y,z-side*x],.057,.041);
    }
    yield;
    turned(bronze,u,2.02,z,.059,.223,.133);
    turned(brass,u,1.451,z,.137,.063,.095);
    place(bronze,new THREE.OctahedronGeometry(.056),u,1.371,z);
    // Weighted folds keep the banner proud of the wall, behind the seal.
    yield;
    const x=1.15*s;
    part(bronze,x,2.449,-d+.45,.604,.072,.078);
    part(fabric,x,1.61,-d+.454,.466,1.63,.06);
    for(const side of [-1,1]){
      part(brass,x+.172*side,1.61,-d+.491,.019,1.62,.019);
      part(brass,x+.19*side,2.429,-d+.46,.042,.12,.112);
    }
    part(fabric,x,.807,-d+.453,.329,.329,.058,.7854);
    part(brass,x,.821,-d+.508,.108,.108,.024,.7854);
    part(brass,x,2.18,-d+.508,.135,.135,.024,.7854);
    yield;
    place(brass,new THREE.OctahedronGeometry(.073),x,.552,-d+.454);
  }
  function* badge(v:number,y:number,f:number,outer:boolean) {
    const mark=outer?paper:brass;
    // Recessed enamel makes the icon legible even at a backlit doorway.
    for(const [m,r,depth,offset] of [
      [bronze,.476,.077,0],[brass,.444,.035,.044],[board,.418,.025,.066],[fabric,.382,.014,.084]
    ] as const) {
      place(m,turning(r*f,r*f,depth,12,offset>0).rotateX(Math.PI/2),0,y,v+offset);
      yield;
    }
    const z=v+.111;
    if(use==='companions'){
      yield;
      place(mark,new THREE.SphereGeometry(.161*f,8,6).scale(1.34,1,.26),0,y-.09*f,z);
      for(let i=-1;i<=1;i++) {
        place(mark,new THREE.SphereGeometry(.072*f,8,5),i*.185*f,y+(.215-.063*Math.abs(i))*f,z);
        yield;
      }
    }else if(use==='forge'){
      for(const s of [-1,1])part(mark,s*.105*f,y-.025*f,z,.102*f,.48*f,.042,-s*.64);
      part(mark,0,y+.15*f,z,.42*f,.103*f,.042);
    }else{
      yield;
      place(mark,new THREE.TorusGeometry(.243*f,.023*f,5,16),0,y,z);
      part(mark,0,y,z,.077*f,.65*f,.041,-.47);
      part(mark,0,y,z,.46*f,.05*f,.041,-.47);
    }
  };
  yield* badge(-d+.407,1.58,1.48,false);
  yield* badge(d+(lake?.27:1.31),lake?2.94:2.96+lift,.78,true);
  yield;
  if(!lake)part(brass,0,3.13+lift,d+1.23,.066,.44,.12);
  // Each use has its own work surface, separate from the wall plaque.
  if(use==='companions'){
    const x=-.72;
    yield;
    turned(board,x,1.12,k,.413,.245,.162,16);
    turned(brass,x,1.172,k,.399,.37,.031,16);
    yield;
    place(timber,new THREE.TorusGeometry(.377,.048,5,16).rotateX(Math.PI/2),x,1.213,k);
    yield;
    place(shell,new THREE.SphereGeometry(.255,14,12).scale(1,1.32,1),x,1.37,k,.19);
    for(const [u,y,r] of [[.58,.179,.16],[.996,.107,.118]]){
      yield;
      turned(clay,u,1.046+y,k,r*1.27,r*.69,y*2,10);
      turned(brass,u,1.033+y*2,k,r*1.31,r*1.29,.047,10);
      yield* spray(u,1.048+2*y,k,r*6.14);
    }
  } else if(use==='forge'){
    const x=-.57;
    yield;
    turned(bronze,x,1.111,k,.236,.356,.152,8);
    turned(steel,x,1.256,k,.252,.154,.218,8);
    part(steel,x,1.395,k,.761,.173,.431);
    part(bronze,x+.382,1.417,k,.093,.131,.339);
    yield;
    place(steel,turning(.012,.104,.355,8).rotateZ(Math.PI/2),x-.553,1.376,k);
    place(opal,new THREE.OctahedronGeometry(.192).scale(1,1.44,.92),x,1.686,k,.33);
    yield;
    part(board,.62,1.112,k,.89,.081,.085,0,-.614);
    part(steel,.91,1.141,k+.201,.229,.20,.45,0,-.614);
    part(brass,.91,1.142,k+.201,.233,.203,.079,0,-.614);
    for(const u of [.57,.88,1.12])turned(brass,u,1.086,k-.251,.086,.086,.102,6);
  } else {
    part(map,0,1.05,k,1.91,.023,.694);
    for(const s of [-1,1]){
      yield;
      const x=s*.964;
      place(map,turning(.083,.083,.702,12).rotateX(Math.PI/2),x,1.118,k);
      place(board,turning(.048,.048,.829,10).rotateX(Math.PI/2),x,1.118,k);
      yield;
      for(const end of [-1,1])place(brass,turning(.073,.073,.046,10)
        .rotateX(Math.PI/2),x,1.118,k+.389*end);
    }
    // A tilted brass sight on a foot, clear of the inked route at centre.
    yield;
    turned(bronze,-.706,1.086,k,.152,.201,.052);
    turned(brass,-.706,1.175,k,.036,.052,.148);
    yield;
    for(const tilt of [.42,-.72])place(brass,new THREE.TorusGeometry(.269,.022,5,20)
        .rotateX(tilt),-.706,1.474,k,.56,-.227);
    yield;
    place(opal,new THREE.OctahedronGeometry(.091),-.706,1.474,k);
    part(brass,-.706,1.474,k,.02,.691,.02,.56,-.227);
    for(const u of [.731,.511]){
      yield;
      turned(bronze,u,1.091,k-.071,.049,.063,.067,8);
      place(opal,new THREE.OctahedronGeometry(.057),u,1.153,k-.071);
    }
  }
  // The copper shade is hung above the player's head. Its ribs frame
  // the warm glass but the viewer can still see the whole counter mark.
  yield;
  part(bronze,0,(h+3.19)*.5,-.65,.036,h-3.19,.036,0,0,undefined,topEnd|underside);
  place(bronze,turning(.091,.356,.193,10,true),0,3.175,-.65,0,Math.PI/10);
  turned(brass,0,3.248,-.65,.11,.158,.04,10);
  yield;
  turned(brass,0,3.081,-.65,.364,.364,.041,10);
  turned(bronze,0,3.033,-.65,.252,.241,.066,10);
  place(paper,underLid(.193,.118,.293,10),0,2.892,-.65,0,Math.PI/10);
  yield;
  for(let i=0;i<6;i++) {
    const a=i*Math.PI/3;
    part(bronze,.163*Math.cos(a),2.888,-.65-.163*Math.sin(a),.024,.325,.024,-.248,a);
  }
  yield;
  turned(bronze,0,2.72,-.65,.16,.079,.094,10);
  turned(brass,0,2.665,-.65,.061,.023,.055);
  yield* dressLodge(a,face);
  yield;
  const room = new THREE.BufferGeometry();
  room.setIndex(indices);
  for (const [name, attr] of Object.entries(channels)) {
    room.setAttribute(name, new THREE.BufferAttribute(attr.array.subarray(0, vertexCount * attr.itemSize), attr.itemSize));
  }
  return room;
}

import * as THREE from 'three';
import { LANDING, PORCH_EDGE, type LodgeSite } from './lodgeSites';
import { SURFACE } from './painterly/lodgePaint';

type Kind=(typeof SURFACE)[keyof typeof SURFACE];
const {timber,board,wall,brass,fabric,stone,stoneDark,paper,clay,bronze,map,leaf,shell,steel,opal}=SURFACE;
const unitBox=new THREE.BoxGeometry(1,1,1);

// All the rooms in one village can share an indexed draw. Bake world
// positions once. Keep the room frame for light and the piece frame for
// each slat, including open doors rotated at right angles to the lintel.
export function furnishLodge(a:LodgeSite) {
  const {half:w,d,top,floor,lake,counter:k,use}=a;
  const dyes=use==='forge'?['#6f3340','#984831']:use==='companions'?['#266869','#317556']:['#344884','#307d86'];
  const colors=['#a0613c','#77412c','#fff0ce','#efbe72',dyes[a.sector==='sector-arch'?1:0],
    '#dac7ab','#8c7266','#ffdc8a','#459294','#6d4230','#ffe7ae','#61b97a','#fff1c8','#547397','#89f6fc'].map(c=>new THREE.Color(c));
  const h=top-floor, {door,lintel,porch}=a;
  const lift=lintel-2.63;
  const pos:number[]=[],norm:number[]=[],local:number[]=[],uv:number[]=[],ink:number[]=[];
  const plan:number[]=[],indices:number[]=[];
  const place=(m:Kind,g:THREE.BufferGeometry,u:number,y:number,v:number,roll=0,angle=0,tone?:THREE.Color,
               sx=1,sy=1,sz=1)=>{
    const p=g.attributes.position,n=g.attributes.normal,base=pos.length/3;
    const ct=Math.cos(roll),st=Math.sin(roll),ca=Math.cos(angle),sa=Math.sin(angle);
    const tint=colors[m],r=tint.r*(tone?.r??1),green=tint.g*(tone?.g??1),b=tint.b*(tone?.b??1);
    const seed=.48*Math.sin(u*85+y*3+v*67);
    for(let i=0;i<p.count;i++){
      const px=p.getX(i)*sx,py=p.getY(i)*sy,pz=p.getZ(i)*sz;
      const rx=ct*px-st*py;
      const x=u+ca*rx+sa*pz,z=v+ca*pz-sa*rx,up=y+st*px+ct*py;
      pos.push(a.x+a.c*x+a.s*z,floor+up,a.z+a.c*z-a.s*x);
      local.push(x,up,z);
      const nx=ct*n.getX(i)-st*n.getY(i),nz=n.getZ(i),ny=st*n.getX(i)+ct*n.getY(i);
      const lx=ca*nx+sa*nz,lz=ca*nz-sa*nx;
      norm.push(a.c*lx+a.s*lz,ny,a.c*lz-a.s*lx);
      // Only the unit boxes are rescaled. The normals stay axis aligned
      // in piece space and need no inverse-transpose for the scale.
      if(sx>=sy&&sx>=sz)uv.push(px,py+pz+seed);
      else if(sy>=sz)uv.push(py,px+pz+seed);
      else uv.push(pz,px+py+seed);
      ink.push(r,green,b,m);
      plan.push(w,d,a.yaw);
    }
    if(g.index)for(const i of g.index.array)indices.push(base+i);
    else for(let i=0;i<p.count;i++)indices.push(base+i);
    if(g!==unitBox)g.dispose();
  };
  const part=(m:Kind,u:number,y:number,v:number,wide:number,tall:number,deep:number,
              roll=0,angle=0,tone?:THREE.Color)=>{
    place(m,unitBox,u,y,v,roll,angle,tone,wide,tall,deep);
  };
  // Closed silhouettes in a few planes. Use the painted ribs for the wide
  // face and a real rim wherever a vessel, seed or light meets open air.
  const turned=(m:Kind,x:number,y:number,z:number,top:number,base:number,height:number,sides=8,
                tone?:THREE.Color)=>{
    place(m,new THREE.CylinderGeometry(top,base,height,sides),x,y,z,0,Math.PI/sides,tone);
  };
  const spray=(x:number,y:number,z:number,scale:number)=>{
    const shadow=new THREE.Color(.48,.68,.61);
    for(let i=0;i<8;i++){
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
  const bottom=Math.min(-1.06,a.low-floor-.52,a.apron-floor-.90);
  if(!lake){
    part(stoneDark,0,(bottom-.24)/2,0,w*2+.34,-bottom-.24,2*d+.34);
  }
  // End grain at the threshold and a continuous foundation under each tread.
  const tread=a.stairRun/a.steps;
  for(let i=0;i<=a.steps;i++){
    const len=i?tread:LANDING+.08;
    const v=d+(i?LANDING+(i-.5)*tread:LANDING/2-.04);
    const surface=i?-(i-1)*a.rise-a.rise*.48:0;
    const base=surface-bottom+.1;
    part(stoneDark,0,surface-base/2-.07,v,porch*2-.10,base,len-.003);
    for(const s of [-1,1])part(stone,s*porch*.5,surface-.045,v,
      porch-.014,.09,len-.008,0,0,i%2?undefined:honey);
  }

  if(lake){
    // A sloping oak stringer locks into both newels. Brass wraps the
    // mortises and two sheltered lanterns mark the turn onto the landing.
    const drop=floor-a.apron, run=a.stairRun;
    const slope=-Math.atan2(drop,run),len=Math.hypot(drop,run);
    for(const s of [-1,1]){
      const u=s*PORCH_EDGE, start=d+LANDING;
      for(const [m,height,thick,depth] of [
        [board,-.08,.26,.17],[timber,.87,.13,.15],[brass,.787,.034,.13],
      ] as const){
        part(m,u,height-drop/2,start+run/2,len,thick,depth,slope,-Math.PI/2);
        part(m,u,height,d+LANDING/2,depth,thick,LANDING+.02);
      }
      for(let i=0;i<=8;i++){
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
          place(board,new THREE.CylinderGeometry(.065,.205,.13,4),u,1.39,v,0,Math.PI/4);
          place(brass,new THREE.SphereGeometry(.053,8,5),u,1.47,v);
        }
      }
    }
  }

  part(coat,0,h/2-.1,-d+.11,w*2,h+.20,.22);
  part(coat,0,(h+lintel)/2,d-.11,door*2,h-lintel,.22);
  part(frame,0,lintel+.05,d,door*2+.45,.20,.45);
  for(const s of [-1,1]){
    part(coat,s*(w-.11),h/2-.1,0,.22,h+.20,2*d-.40);
    part(coat,s*(w+door)/2,h/2-.1,d-.11,w-door,h+.20,.22);
    part(frame,s*(door+.10),1.33+lift*.5,d-.05,.20,2.73+lift,.53);
    // Twin leaves open inward along the jambs with separate strap hinges.
    for(let n=0;n<5;n++)part(timber,s*(door+.07),1.24+lift*.5,d-.29-.184*n,
      .177,2.42+lift,.103,0,Math.PI/2,n%2?dark:undefined);
    for(const y of [.39,1.99+lift])part(brass,s*door,y,d-.65,.067,.087,.85);
    part(brass,s*(door-.04),1.14,d-.98,.11,.20,.105);
    part(frame,s*(w-.225),.20,0,.17,.40,d*2-.40);
    part(frame,s*(w-.225),h-.12,0,.24,.30,d*2-.40);
    for(const v of [-d+.3, -1.87, 1.62, d-.32]){
      part(frame,s*(w-.23),h/2,v,.27,h,.225);
      // The lower end lands in the upright. The upper end seats in the
      // cross tie on this very frame, including the two gable frames.
      part(frame,s*(w-.644),h-.44,v,1.08,.154,.178,-s*.695);
      if(s===1)part(timber,0,h-.104,v,2*w-.44,.222,.215);
      part(bronze,s*(w-.37),h-.747,v,.063,.204,.225);
    }
    // Scarf joints in the dado and a darker strip immediately under the cap.
    if(s===1)part(board,0,.48,-d+.238,2*w-.48,.91,.044,0,0,dark);
    part(timber,s*(w-.26),.48,0,.072,.91,2*d-.4);
    part(timber,s*(w-.28),.977,0,.132,.086,2*d-.34);
    if(s===1)part(timber,0,.976,-d+.271,2*w-.43,.089,.132);
    // Occupied windows with lintel, muntins, two shutters and a sill.
    const windowX=s*a.windowX;
    for(const face of lake?[1,-1]:[-1]){
      const front=d+(face>0?.03:-.24);
      part(frame,windowX,1.98,front,1.13,1.34,.11);
      part(paper,windowX,1.98,front+face*.07,.88,1.11,.068);
      for(const cross of [-1,1])part(frame,windowX+.19*cross,1.98,front+face*.124,.049,1.12,.04);
      part(frame,windowX,2.08,front+face*.119,.92,.062,.048);
      part(frame,windowX,1.34,front+face*.10,1.29,.11,.32);
    }
  }

  // A scalloped valance over the lintel carries the same dye as the
  // inside banners. Leave the centre clear for the swinging sign.
  if(!lake)for(const s of [-1,1]){
    const z=d+1.297;
    part(fabric,s*1.095,2.57+lift,z,1.48,.285,.032);
    part(brass,s*1.095,2.65+lift,z+.021,1.47,.026,.021);
    for(let i=0;i<4;i++){
      const x=s*(.542+.367*i);
      place(fabric,new THREE.CylinderGeometry(.186,.186,.034,8).rotateX(Math.PI/2),x,2.47+lift,z);
      part(brass,x,2.433+lift,z+.023,.081,.081,.021,.785);
    }
    const x=s*a.windowX;
    part(board,x,1.423,d+.31,.96,.105,.21);
    for(const t of [-1,1])part(bronze,x+t*.31,1.362,d+.20,.08,.14,.29);
    if(use==='companions'){
      part(timber,x,1.58,d+.31,.871,.225,.196);
      part(brass,x,1.66,d+.313,.906,.037,.216);
      for(const j of [-1,0,1])spray(x+j*.274,1.68,d+.3,.63);
    }
  }
  // Grounding shadows and alternating end joints are part of the planks.
  const length=2*d-.42;
  const count=Math.round(length/.42);
  const width=(2*w-.42);
  for(let i=0;i<count;i++){
    const seam=(.18*Math.sin(1.4*i)+.49)*width;
    for(const side of [-1,1]){
      const span=side===1?width-seam:seam;
      const tone=1-.13*Math.abs((i+.5)/count*2-1)+.077*Math.cos(i*7.97+side);
      part(timber,side*(width-span)/2,-.042,((i+.5)/count-.5)*length,span-.012,.084,
        length/count-.012,0,0,new THREE.Color(tone,tone*.94,tone*.89));
    }
  }
  part(timber,0,-.102,0,w*2-.36,.058,2*d-.38,0,0,dark);
  part(fabric,0,.009,1.02,1.8,.015,2*d-2.75);
  for(const s of [-1,1]){
    part(brass,s*.786,.020,1.02,.037,.009,2*d-2.92);
    // Two banks of cubbies, with a group of bound ledgers or ceramic jars.
    const u=s*(w-.39);
    for(const v of [-1.85,-.55,.97])part(timber,u,.94,v,.43,1.83,.09);
    for(const y of [.20,.80,1.34,1.90])part(timber,u,y,-.44,.44,.085,2.92);
    for(let i=0;i<7;i++){
      const height=.28+.055*(i%4);
      const v=-1.66+i*.137;
      part(i%3===0?board:i%2?fabric:clay,u,.847+height/2,v,.26,height,.122);
      for(const y of [.902,.797+height])part(brass,u-s*.131,y,v,.012,.022,.119);
      part(stone,u-s*.131,.837+height*.56,v,.013,.074,.079);
    }
    for(const v of [-.12,.35,.74]){
      place(clay,new THREE.CylinderGeometry(.114,.142,.27,9),u,1.52,v);
      place(brass,new THREE.CylinderGeometry(.132,.13,.064,9),u,1.68,v);
    }
  }
  part(timber,0,h-.107,-.65,2*w-.44,.226,.186);
  part(timber,0,h+.016,0,2*w-.39,.09,2*d-.39,0,0,dark);
  // Back counter. The emblem is repeated under the exterior awning so it
  // can be read from the lane before stepping inside.
  part(timber,0,.48,k,2.83,.94,.78);
  part(board,0,.97,k,2.98,.13,.91);
  part(brass,0,.88,k+.411,2.88,.05,.06);
  for(const u of [-1.37,-.64,.64,1.37])part(frame,u,.48,k+.39,.085,.87,.08,0,0,honey);
  part(fabric,0,.52,k+.438,1.06,.68,.04);
  part(board,0,.094,k+.39,2.82,.115,.10);
  for(const s of [-1,1]){
    const x=s*1.003;
    for(const y of [.312,.646]){
      part(board,x,y,k+.406,.606,.31,.045,0,0,dark);
      part(timber,x,y,k+.439,.55,.251,.046);
      part(bronze,x,y+.025,k+.468,.18,.081,.025);
      place(brass,new THREE.TorusGeometry(.061,.013,4,10),x,y-.042,k+.49);
    }
    part(brass,s*.477,.52,k+.465,.019,.69,.015);
    for(const y of [.146,.851])part(brass,s*1.378,y,k+.437,.096,.057,.017);
  }
  part(timber,0,1.49,-d+.237,3.19,1.84,.12);
  part(fabric,0,1.49,-d+.319,2.98,1.64,.056);
  for(const s of [-1,1]){
    const u=1.92*s,z=-d+.577;
    part(board,u,2.30,-d+.448,.14,.139,.46);
    part(bronze,u,2.085,z,.062,.414,.062);
    turned(brass,u,2.205,z,.051,.051,.08);
    turned(paper,u,1.735,z,.162,.162,.36);
    for(const y of [1.532,1.924]){
      turned(bronze,u,y,z,.211,.211,.073);
      turned(brass,u,y,z,.215,.215,.021);
    }
    for(const side of [-1,1])for(const turn of [-1,1]){
      part(bronze,u+.116*side,1.739,z+.116*turn,.032,.372,.032,0,.785);
    }
    turned(bronze,u,2.02,z,.059,.223,.133);
    turned(brass,u,1.451,z,.137,.063,.095);
    place(bronze,new THREE.OctahedronGeometry(.056),u,1.371,z);
    // Weighted folds keep the banner proud of the wall, behind the seal.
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
    place(brass,new THREE.OctahedronGeometry(.073),x,.552,-d+.454);
  }
  const badge=(v:number,y:number,f:number,outer:boolean)=>{
    const mark=outer?paper:brass;
    // Recessed enamel makes the icon legible even at a backlit doorway.
    for(const [m,r,depth,offset] of [
      [bronze,.476,.077,0],[brass,.444,.035,.044],[board,.418,.025,.066],[fabric,.382,.014,.084]
    ] as const)place(m,new THREE.CylinderGeometry(r*f,r*f,depth,12).rotateX(Math.PI/2),0,y,v+offset);
    const z=v+.111;
    if(use==='companions'){
      place(mark,new THREE.SphereGeometry(.161*f,8,6).scale(1.34,1,.26),0,y-.09*f,z);
      for(let i=-1;i<=1;i++)place(mark,new THREE.SphereGeometry(.072*f,8,5),i*.185*f,y+(.215-.063*Math.abs(i))*f,z);
    }else if(use==='forge'){
      for(const s of [-1,1])part(mark,s*.105*f,y-.025*f,z,.102*f,.48*f,.042,-s*.64);
      part(mark,0,y+.15*f,z,.42*f,.103*f,.042);
    }else{
      place(mark,new THREE.TorusGeometry(.243*f,.023*f,5,16),0,y,z);
      part(mark,0,y,z,.077*f,.65*f,.041,-.47);
      part(mark,0,y,z,.46*f,.05*f,.041,-.47);
    }
  };
  badge(-d+.407,1.58,1.48,false);
  badge(d+(lake?.27:1.31),lake?2.94:2.96+lift,.78,true);
  if(!lake)part(brass,0,3.13+lift,d+1.23,.066,.44,.12);
  // Each use has its own work surface, separate from the wall plaque.
  if(use==='companions'){
    const x=-.72;
    turned(board,x,1.12,k,.413,.245,.162,16);
    turned(brass,x,1.172,k,.399,.37,.031,16);
    place(timber,new THREE.TorusGeometry(.377,.048,5,16).rotateX(Math.PI/2),x,1.213,k);
    place(shell,new THREE.SphereGeometry(.255,14,12).scale(1,1.32,1),x,1.37,k,.19);
    for(const [u,y,r] of [[.58,.179,.16],[.996,.107,.118]]){
      turned(clay,u,1.046+y,k,r*1.27,r*.69,y*2,10);
      turned(brass,u,1.033+y*2,k,r*1.31,r*1.29,.047,10);
      spray(u,1.048+2*y,k,r*6.14);
    }
  } else if(use==='forge'){
    const x=-.57;
    turned(bronze,x,1.111,k,.236,.356,.152,8);
    turned(steel,x,1.256,k,.252,.154,.218,8);
    part(steel,x,1.395,k,.761,.173,.431);
    part(bronze,x+.382,1.417,k,.093,.131,.339);
    place(steel,new THREE.CylinderGeometry(.012,.104,.355,8).rotateZ(Math.PI/2),x-.553,1.376,k);
    place(opal,new THREE.OctahedronGeometry(.192).scale(1,1.44,.92),x,1.686,k,.33);
    part(board,.62,1.112,k,.89,.081,.085,0,-.614);
    part(steel,.91,1.141,k+.201,.229,.20,.45,0,-.614);
    part(brass,.91,1.142,k+.201,.233,.203,.079,0,-.614);
    for(const u of [.57,.88,1.12])turned(brass,u,1.086,k-.251,.086,.086,.102,6);
  } else {
    part(map,0,1.05,k,1.91,.023,.694);
    for(const s of [-1,1]){
      const x=s*.964;
      place(map,new THREE.CylinderGeometry(.083,.083,.702,12).rotateX(Math.PI/2),x,1.118,k);
      place(board,new THREE.CylinderGeometry(.048,.048,.829,10).rotateX(Math.PI/2),x,1.118,k);
      for(const end of [-1,1])place(brass,new THREE.CylinderGeometry(.073,.073,.046,10)
        .rotateX(Math.PI/2),x,1.118,k+.389*end);
    }
    // A tilted brass sight on a foot, clear of the inked route at centre.
    turned(bronze,-.706,1.086,k,.152,.201,.052);
    turned(brass,-.706,1.175,k,.036,.052,.148);
    for(const tilt of [.42,-.72])place(brass,new THREE.TorusGeometry(.269,.022,5,20)
        .rotateX(tilt),-.706,1.474,k,.56,-.227);
    place(opal,new THREE.OctahedronGeometry(.091),-.706,1.474,k);
    part(brass,-.706,1.474,k,.02,.691,.02,.56,-.227);
    for(const u of [.731,.511]){
      turned(bronze,u,1.091,k-.071,.049,.063,.067,8);
      place(opal,new THREE.OctahedronGeometry(.057),u,1.153,k-.071);
    }
  }
  // The copper shade is hung above the player's head. Its ribs frame
  // the warm glass but the viewer can still see the whole counter mark.
  part(bronze,0,(h+3.19)*.5,-.65,.036,h-3.19,.036);
  turned(bronze,0,3.175,-.65,.091,.356,.193,10);
  turned(brass,0,3.248,-.65,.11,.158,.04,10);
  turned(brass,0,3.081,-.65,.364,.364,.041,10);
  turned(bronze,0,3.033,-.65,.252,.241,.066,10);
  turned(paper,0,2.892,-.65,.193,.118,.293,10);
  for(let i=0;i<6;i++) {
    const a=i*Math.PI/3;
    part(bronze,.163*Math.cos(a),2.888,-.65-.163*Math.sin(a),.024,.325,.024,-.248,a);
  }
  turned(bronze,0,2.72,-.65,.16,.079,.094,10);
  turned(brass,0,2.665,-.65,.061,.023,.055);
  const room=new THREE.BufferGeometry();
  room.setIndex(indices);
  for(const [key,values,components] of [
    ['position',pos,3],['normal',norm,3],['room',local,3],['grain',uv,2],['ink',ink,4],['plan',plan,3]
  ] as const)room.setAttribute(key,new THREE.Float32BufferAttribute(values,components));
  return room;
}

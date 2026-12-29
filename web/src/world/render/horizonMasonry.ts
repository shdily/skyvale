import type { CourtBuilder, Profile } from './painterly/windStone';

const tau=2*Math.PI;
const ivory='#fff1d5', stone='#e6d1b5', gold='#ffce62', rose='#ba2940', indigo='#234891';
const sapphire='#217bab', dark='#4a4268', amber='#ffb844';
type Point=readonly [number,number,number];

function outlook(a:CourtBuilder,x:number,z:number,r:number,y:number,h:number,n:number) {
  // Tall inset panes split the white courses even when the tower occupies
  // only a dozen screen pixels. Each reveal sits on a tangent of the shaft.
  const w=Math.min(1.57,r*Math.sin(Math.PI/n)*.52);
  for(let i=0;i<n;i++) {
    const t=i*tau/n, s=Math.sin(t), c=Math.cos(t);
    const p=(u:number,v:number):Point=>[x+(r+.06)*s+u*c,y+v*h,z+(r+.06)*c-u*s];
    a.quad(p(-w,0),p(w,0),p(w,.76),p(-w,.76),i%3?indigo:amber,6);
    a.quad(p(-w,.76),p(w,.76),p(w*.24,1),p(-w*.24,1),i%3?indigo:amber,6);
  }
}

function turret(a:CourtBuilder,x:number,z:number,r:number,base:number,top:number,roof:string,n:number) {
  const h=top-base, shoulder=base+h*.64;
  a.lathe(x,base,z,[[r*1.28,-1],[r*1.26,h*.12],[r,h*.18],[r,h*.58],
    [r*1.22,h*.61],[r*1.22,h*.64]],ivory,0,n);
  outlook(a,x,z,r,base+.365*h,h*.179,n/2);
  a.lathe(x,shoulder,z,[[r*1.19,-.88],[r*1.27,-.57],[r*1.27,.33],[r*.99,.45]],gold,2,n);
  a.lathe(x,shoulder,z,[[r*1.2,.31],[r*.61,h*.117],[r*.36,h*.194],
    [r*.42,h*.20],[.12,h*.32]],roof,3,n);
  a.lathe(x,top,z,[[.13,-.06*h],[.105*r,-.047*h],[.061*r,-.026*h],[.018,0]],gold,2,8);
}

function plateau(a:CourtBuilder,r:number,top:number,n:number) {
  // Three pitches of wind-carved white granite. The foot extends below
  // sea level even from a high lateral flight along the coastal boundary.
  a.lathe(0,0,0,[[r,-56],[r,.4],[.86*r,.36*top],[.76*r,.62*top],
    [.713*r,.81*top],[.664*r,top-4.9]],'#7b8292',4,n,.12,.116);
  a.lathe(0,0,0,[[.664*r,top-4.9],[.693*r,top-2.1],[.644*r,top],[.001,top]],'#6ea968',4,n,.12,.116);
  for(let i=0;i<9;i++) {
    const t=i*tau/9, x=.718*r*Math.sin(t), z=.718*r*Math.cos(t);
    const h=top*(.58+.19*Math.sin(t*3+.29)+.07*Math.cos(i*14.8));
    a.lathe(x,0,z,[[r*.183,-28],[r*.17,h*.43],[r*.144,h*.87],[r*.13,h],[.002,h+2]],
      i%2?'#9498a9':'#8a8392',4,7,i,.14);
  }
}

/** A walk spirals twice around a single taper. The ascending tread, its
 * underside, fascia and gold lip share the same endpoints on every bay. */
export function spiralBeacon(a:CourtBuilder,compact:boolean) {
  const n=compact?20:28, y=98;
  plateau(a,76,y,n);
  a.lathe(0,0,0,[[26,y-2],[26,101],[23,104],[20,105],[19.5,112],
    [13.5,118],[9.3,166],[8.8,170],[12.4,173],[12.4,182]],ivory,0,n);
  a.lathe(0,0,0,[[22,102],[23.7,102.4],[23.7,103.4],[19,105]],gold,2,n);
  outlook(a,0,0,19.58,105.7,5.88,n/2);
  outlook(a,0,0,12.4,173.92,7.14,n/2);
  for(let j=0;j<3;j++){
    const h=119+j*16, r=13.6-j*1.42;
    const point=(i:number,u:number,v:number):Point=>{
      const t=i*tau/12;
      return [(r-1.2*v)*Math.sin(t)+u*Math.cos(t),h+v*13.41,
        (r-1.2*v)*Math.cos(t)-u*Math.sin(t)];
    };
    for(let i=0;i<12;i++){
      a.quad(point(i,-1.05,0),point(i,1.05,0),point(i,.71,1),point(i,-.71,1),sapphire,6);
    }
  }
  const parts=compact?80:112;
  for(let i=0;i<parts;i++) {
    const p=(j:number,u:number,v:number):Point=>{
      const t=j/parts, angle=t*tau*2.31-.59, r=13.5-4.58*t+u;
      return [r*Math.sin(angle),114.3+t*57.6+v,r*Math.cos(angle)];
    };
    const q=(j:number,top:number)=>p(j,6.91,top);
    a.quad(p(i,0,-1.31),p(i+1,0,-1.31),q(i+1,-1.31),q(i,-1.31),stone,0);
    a.quad(q(i,-1.31),q(i+1,-1.31),q(i+1,.32),q(i,.32),ivory,0);
    a.quad(q(i,.32),q(i+1,.32),q(i+1,.89),q(i,.89),gold,2);
    a.quad(q(i,.89),q(i+1,.89),p(i+1,-.48,.89),p(i,-.48,.89),ivory,1);
    if(i%4===0){
      const x=p(i,5.33,-1.05);
      a.lathe(...x,[[.28,-6.48],[.63,-1.06],[1.1,.06]],gold,2,5);
    }
  }
  a.lathe(0,0,0,[[11.8,181.6],[13.11,182],[13.12,183.1],[8,184.27]],gold,2,n);
  a.lathe(0,0,0,[[11.6,183.29],[7.91,186.23],[4.39,191.97],[.69,198.72]],indigo,3,n);
  a.lathe(0,0,0,[[.79,197.46],[1.42,198.67],[.57,199.81],[.05,205]],gold,2,8);
  for(let i=0;i<6;i++){
    const t=i*tau/6;
    turret(a,10.7*Math.sin(t),10.7*Math.cos(t),1.86,171,189+i%2*4,gold,8);
  }
}

function roof(a:CourtBuilder,x:number,z:number,r:number,y:number,rise:number,tint:string,n:number) {
  const course:Profile[]=[];
  for(let j=0;j<=8;j++) {
    const t=j*Math.PI/16;
    course.push([r*(.138+.862*Math.cos(t)),y+rise*Math.sin(t)]);
  }
  a.lathe(x,0,z,course,tint,3,n);
  for(let i=0;i<n;i+=2) {
    const angle=tau*i/n;
    const p=(j:number,k:number):Point=>{
      const [rad,h]=course[j];
      const t=angle+k*(.011+.16/rad);
      return [x+(rad+.171)*Math.sin(t),h+.17,z+(rad+.171)*Math.cos(t)];
    };
    for(let j=0;j<8;j++)a.quad(p(j,-1),p(j,1),p(j+1,1),p(j+1,-1),gold,2);
  }
  const h=y+rise;
  a.lathe(x,h,z,[[r*.115,-.3],[r*.174,.1],[r*.161,r*.24],[r*.093,r*.28],
    [r*.04,r*.43],[.04,r*.63]],gold,2,12);
}

export function cloudVillage(a:CourtBuilder) {
  // Across the bay a house may occupy just sixteen pixels. Alternate the
  // actual ridge direction and carry the glazed eaves around all four sides.
  const pigments=[indigo,'#b73544',rose,sapphire,'#ce4c36'];
  for(let i=-6;i<=6;i++){
    const t=i*.204,s=Math.sin(t),c=Math.cos(t),r=43.86+.19*Math.sin(3.4*i);
    const end=i%3===0 || Math.abs(i)===2;
    const h=4.66+1.82*Math.sin(i*1.71+.24)+(i===0?1:0);
    const rise=(end?4.55:3.31)+.34*Math.cos(i*2.21);
    const w=3.65+.072*Math.sin(i*5), d=3.63, toe=-2.5;
    const tile=pigments[(i+10)%5], frame='#67405a';
    const p=(u:number,v:number,y:number):Point=>[s*(r+v)+c*u,52+y,c*(r+v)-s*u];
    const q=end?(u:number,v:number,y:number)=>p(-v,u,y):p;
    const wall=end?ivory:'#f5d9b8';
    for(const k of [-1,1]){
      a.quad(p(-k*w,k*d,toe),p(k*w,k*d,toe),p(k*w,k*d,h),p(-k*w,k*d,h),wall,0,0,0,w*2,h-toe);
      a.quad(p(k*w,k*d,toe),p(k*w,-k*d,toe),p(k*w,-k*d,h),p(k*w,k*d,h),stone,0,0,0,d*2,h-toe);
      // Tall narrow lights on the returns, exposed from the coastal flight.
      for(const v of [-1.56,1.56]){
        const x=k*(w+.039), b=h*.36;
        a.quad(p(x,v+k*.57,b),p(x,v-k*.57,b),p(x,v-k*.44,h-.61),p(x,v+k*.44,h-.61),indigo,6);
      }
    }

    const span=end?d:w, width=end?w:d;
    const e=width+.341, lip=span+.306, knee=width*.607;
    const turn=h+.244*rise, peak=h+rise, cap=.136;
    for(const k of [-1,1]){
      const x=k*span;
      a.quad(q(x,k*e,h),q(x,-k*e,h),q(x,-k*knee,turn),q(x,k*knee,turn),wall,0);
      a.quad(q(x,k*knee,turn),q(x,-k*knee,turn),q(x,-k*cap,peak),q(x,k*cap,peak),wall,0);
      for(const [near,far,bottom,top] of [[e,knee,h,turn],[knee,cap,turn,peak]]){
        const z=k*near, v=k*far;
        a.quad(q(-k*lip,z,bottom),q(k*lip,z,bottom),q(k*lip,v,top),q(-k*lip,v,top),
          tile,3,0,bottom-h,2*lip,top-bottom);
        for(const side of [-1,1]){
          const u=side*lip;
          const t=side===k?z:v, b=side===k?bottom:top;
          const f=side===k?v:z, y=side===k?top:bottom;
          a.quad(q(u,t,b-.26),q(u,f,y-.26),q(u,f,y),q(u,t,b),gold,2);
          a.quad(q(u,t,b-.26),q(side*span,t,b-.26),q(side*span,f,y-.26),q(u,f,y-.26),frame,5);
        }
      }
      a.quad(q(-k*lip,k*e,h-.29),q(k*lip,k*e,h-.29),q(k*lip,k*e,h),q(-k*lip,k*e,h),frame,5);
      a.quad(q(-k*lip,k*e,h-.29),q(-k*lip,k*width,h-.29),q(k*lip,k*width,h-.29),q(k*lip,k*e,h-.29),frame,5);
      a.quad(q(-k*lip,k*cap,peak),q(k*lip,k*cap,peak),q(k*lip,0,peak+.15),
        q(-k*lip,0,peak+.15),gold,2);
    }

    // A peaked stone reveal keeps each lit opening distinct in the haze.
    const panel=(x:number,y:number,z:number,w:number,b:number,tone:string,kind:number)=>{
      a.quad(p(x-w,z,y),p(x+w,z,y),p(x+w,z,b),p(x-w,z,b),tone,kind);
    };
    const sill=h*.226, arch=h*.712;
    for(const k of [-1,1]){
      const u=k*2.146;
      panel(u,sill-.19,d+.055,.915,arch,indigo,0);
      panel(u,sill,d+.094,.661,arch,amber,6);
      a.quad(p(u-.915,d+.055,arch),p(u+.915,d+.055,arch),p(u+.17,d+.055,h-.39),p(u-.17,d+.055,h-.39),indigo,0);
      panel(u,sill-.23,d+.142,1.021,sill,gold,2);
    }
    const door=Math.min(h*.68,2.61);
    panel(0,-.24,d+.04,.874,door,frame,5);
    panel(0,door,d+.076,1.127,door+.269,gold,2);
    if(end){
      for(const [radius,z,tone,kind] of [[1.005,d+.09,indigo,0],[.631,d+.15,amber,6]] as const){
        const y=h+1.395;
        a.quad(p(-radius,z,y),p(0,z,y-radius),p(radius,z,y),p(0,z,y+radius),tone,kind);
      }
      panel(0,h-.345,d+.083,w,h,frame,5);
    } else {
      // Capped flues emerge through the far pitch, in silhouette over the road.
      const u=i%2?2.1:-1.88, y=peak+.924;
      for(const k of [-1,1]){
        const f=(x:number,z:number,b:number)=>p(u+x,z-1.34,b);
        a.quad(f(-k*.48,k*.48,h),f(k*.48,k*.48,h),f(k*.48,k*.48,y),f(-k*.48,k*.48,y),stone,0);
        a.quad(f(k*.48,k*.48,h),f(k*.48,-k*.48,h),f(k*.48,-k*.48,y),f(k*.48,k*.48,y),ivory,0);
        a.quad(f(-k*.64,k*.64,y-.31),f(k*.64,k*.64,y-.31),f(k*.64,k*.64,y),f(-k*.64,k*.64,y),frame,5);
        a.quad(f(k*.64,k*.64,y-.31),f(k*.64,-k*.64,y-.31),f(k*.64,-k*.64,y),f(k*.64,k*.64,y),frame,5);
      }
      a.quad(p(u-.64,-.70,y),p(u+.64,-.70,y),p(u+.64,-1.98,y),p(u-.64,-1.98,y),gold,2);
    }
  }
}

/** Crowned outpost west of the playable sea. Its lower houses, curtain
 * wall and rose cupola are three real depths when seen from either cape. */
export function cloudPalace(a:CourtBuilder,compact:boolean) {
  const n=compact?24:32;
  plateau(a,83,52,n);
  cloudVillage(a);
  a.lathe(0,0,0,[[39.7,51.48],[39.7,66.31],[40.7,68.1],[40.7,69.3],[.001,69.3]],stone,0,n);
  outlook(a,0,0,39.7,54.19,10.88,n);
  a.lathe(0,0,0,[[39,65.78],[41,66.25],[41,67.11],[39.27,67.45]],gold,2,n);
  a.lathe(0,0,0,[[24.38,68.49],[24.38,90.02],[22,91.1],[22,105.21],
    [23.7,106.22],[23.7,108.33]],ivory,0,n);
  outlook(a,0,0,24.38,72.63,14.52,16);
  outlook(a,0,0,22,92.14,12.11,16);
  a.lathe(0,0,0,[[21.7,105.48],[24.07,106.48],[24.14,108.91],[21,109.2]],gold,2,n);
  roof(a,0,0,23.64,108.71,26.5,rose,n);
  for(const [x,z,r,h] of [[-44,8,5.65,93],[43,10,5.97,87],[-32,-19,6.94,123],
    [32,-20,6.35,128],[-23,24,5.14,100],[24,25,5.14,94],[-8,-31,6.9,159],[13,-30,5.87,139]]){
    turret(a,x,z,r,51.76,h,x<0?indigo:rose,compact?10:12);
  }
  for(const s of [-1,1]) {
    a.lathe(10*s,0,34,[[7,51.73],[7,77],[7.65,78.5]],ivory,0,16);
    outlook(a,10*s,34,7,65.57,9.58,8);
    roof(a,10*s,34,7.68,78.29,8.41,indigo,16);
  }
}

/** Golden sanctuary on a neighbouring splinter of the tree island. */
export function skyTemple(a:CourtBuilder) {
  const x=7,z=-48;
  a.lathe(x,0,z,[[.38,83],[6.3,94],[13.55,101],[16.32,107.84],[15.67,111.74]],dark,4,16,.2,.1);
  a.lathe(x,0,z,[[15.67,111.74],[16.5,113.27],[14.86,115],[.01,115]],'#88c75a',4,16,.2,.1);
  a.lathe(x,0,z,[[11.8,114.83],[11.8,116.16],[10.3,116.72],[.001,116.72]],ivory,0,20);
  for(let i=0;i<10;i++){
    const t=i*tau/10;
    a.lathe(x+8.65*Math.sin(t),0,z+8.65*Math.cos(t),
      [[1.12,116.65],[.74,118.34],[.74,126.27],[1.32,127.39]],ivory,0,6);
  }
  a.lathe(x,0,z,[[.01,127.23],[11,127.23],[11.3,128.67],[9.15,129.86]],gold,2,20);
  roof(a,x,z,9.98,129.35,10.84,'#e5a02c',20);
  a.lathe(x,0,z,[[.01,116.4],[1.03,119.7],[2.7,122.11],[.01,126.4]],amber,6,8);
}

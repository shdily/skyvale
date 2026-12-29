import { Craft, ink, oak, slate, teal, trim, vermilion,
  LAMP, STONE, TILE, WOOD, type Point } from './marketCraft';

const pi=Math.PI, copper='#bb6840', cedar='#a96236', navy='#283c67', ice='#dff4ff';
const sides=[-1,1];
const eighth=pi/4;

// Each octagonal face has its own tangent. Reuse this frame for the ribs,
// carpentry and clipped corners of the windows on the tapering towers.
function elevation(a:number, y:number, z:number) {
  const s=Math.sin(a), c=Math.cos(a);
  return (u:number,h:number,r:number):Point=>[r*s+u*c,y+h,z+r*c-u*s];
}

type Roof = 'beacon' | 'watch' | 'mill';
const roofs = {
  beacon:[vermilion,'#a73434',copper],
  watch:[navy,'#37557e',ice],
  mill:[teal,'#206667','#82bb8b'],
};

// Replace each thin cone with a closed eight-sided roof, a wooden return
// and staggered courses. The previous eave radius and apex stay in place.
function* roof(c:Craft,style:Roof,y:number,z:number,r:number,h:number) {
  const [tile,shadow,edge]=roofs[style];
  const rows=c.compact?3:5;
  for(let j=0;j<8;j++) {
    yield;
    const point=elevation(j*eighth,y,z);
    const at=(u:number,t:number,lift=0)=>point(u*r*(1-t)*Math.sin(pi/8),h*t+lift,
      r*(1-t)*Math.cos(pi/8));
    const a=at(-1,0,-.24), b=at(1,0,-.24);
    c.panel(ink,WOOD,a,[0,y-.24,z],b);
    c.panel(oak,WOOD,a,b,at(1,0,-.083),at(-1,0,-.083));
    c.panel(edge,0,at(-1,0,-.083),at(1,0,-.083),at(1,0,.017),at(-1,0,.017));
    for(let row=0;row<rows;row++) {
      const t=row/rows, top=(row+1)/rows;
      if(row) c.panel(shadow,TILE,at(-1,t),at(1,t),at(1,t,.063),at(-1,t,.063));
      const n=rows-row+(row%2), lift=row ? .063 : .017;
      if (row===rows-1) {
        c.panel(tile,TILE,at(-1,t,lift),at(1,t,lift),[0,y+h,z]);
        continue;
      }
      for(let i=0;i<n;i++) {
        const u=2*i/n-1, v=2*(i+1)/n-1;
        c.panel((i+j+row)%3 ? tile:shadow,TILE,at(u,t,lift),at(v,t,lift),at(v,top),at(u,top));
      }
    }
    c.beam(style==='watch'?ice:copper,at(-1,0,.024),at(-1,1),.094,0);
  }
}

function door(c:Craft,y:number,z:number,r:number,width:number,cap:number) {
  const n=c.compact?3:5;
  for(let i=1;i<n;i++) {
    c.box(ink,width*(i/n-.5),y+cap*.5,z+r,.024,cap-.14,.032,WOOD);
  }
  for (const s of sides) {
    c.box('#664435',s*(width*.5+.088),y+cap*.5,z+r-.141,.173,cap,.217,WOOD);
    c.box('#d1aa7a',s*(width*.5+.088),y+.411,z+r-.154,.259,.81,.251,STONE);
    for(const h of [.9,cap-.62]) {
      c.box(ink,s*width*.37,y+h,z+r+.032,width*.289,.113,.056,WOOD);
      if(!c.compact)c.jewel(trim,s*width*.279,y+h,z+r+.061,.055,.056,.048);
    }
    c.beam(cedar,[s*(width*.5+.097),y+cap-.241,z+r-.128],[0,y+cap+.357,z+r-.132],.171);
  }
  c.box(oak,0,y+cap-.058,z+r-.125,width+.521,.228,.233,WOOD);
  c.box(trim,0,y+cap+.048,z+r-.092,width+.499,.048,.242);
}

export function* seaLantern(c:Craft,y:number,z:number) {
  yield* roof(c,'beacon',y+20.04,z,2.82,2.36);
  door(c,y,z,3.368,1.53,3.538);
  for(let i=0;i<8;i++) {
    yield;
    const a=i*eighth, p=elevation(a,y,z);
    c.beam(oak,p(0,14.614,1.84),p(0,16.049,3.058),.223);
    c.beam(trim,p(0,19.197,1.93),p(0,19.866,2.522),.097,0);
    if(i%2)continue;
    for(const h of [6.2,12.1]) {
      const r=(3.35-(h-1)*.094)*.93;
      c.box(trim,...p(0,h-.823,r+.065),1.271,.174,.531,0,0,a);
      c.box('#416184',...p(0,h+.829,r+.085),1.194,.169,.457,WOOD,0,a);
      c.box(navy,...p(0,h+.171,r+.222),.618,.091,.065,WOOD,0,a);
      if(!c.compact)c.box(navy,...p(0,h,r+.233),.051,1.327,.062,WOOD,0,a);
    }
  }
  // A course of wave-worn sandstone at the foot, a dark drip moulding
  // below the gallery, and a warm course marking the lantern sill.
  c.column('#c8b398',0,y+1.027,z,3.613,.253,STONE);
  c.column(navy,0,y+15.272,z,2.366,.22,WOOD);
  c.column(copper,0,y+16.564,z,2.162,.211,WOOD);
}

export function* millHouse(c:Craft,y:number,z:number) {
  yield* roof(c,'mill',y+11.395,z,3.7,3.99);
  door(c,y,z,3.654,1.76,3.87);
  c.jewel(trim,.518,y+1.76,z+3.689,.118,.129,.076);
  for(const [h,r] of [[5.906,3.229],[9.279,2.921]])c.column(ink,0,y+h,z,r,.227,WOOD);
  for(let i=0;i<8;i++) {
    yield;
    const a=i*eighth,p=elevation(a,y,z),rib=elevation(a+pi/8,y,z);
    c.beam(oak,rib(0,1.603,3.592),rib(0,11.104,2.59),.215);
    if(i!==0) {
      const s=i%2 ? -1 : 1;
      c.beam(cedar,p(-s*1.308,1.793,3.263),p(s*1.148,5.921,2.929),.178);
    }
    c.beam(ink,p(0,10.121,2.402),p(0,11.249,3.259),.198);
    c.box(copper,...p(0,6.55,2.888),1.563,.187,.514,WOOD,0,a);
    c.box(ink,...p(0,8.727,2.764),1.461,.169,.656,WOOD,0,a);
    c.box(oak,...p(0,7.65,3.073),.083,1.891,.109,WOOD,0,a);
    for(const s of sides) {
      c.box(i%2?teal:vermilion,...p(s*.689,7.65,2.835),.271,1.816,.143,WOOD,0,a);
      if(!c.compact)for(const h of [7.059,8.241])
        c.box(trim,...p(s*.689,h,2.914),.283,.092,.049,0,0,a);
    }
  }
}

export function* frostWatch(c:Craft,y:number,z:number) {
  yield* roof(c,'watch',y+16.575,z,4.34,4.05);
  const glow='#ffb65d';
  for(let i=0;i<8;i++) {
    yield;
    const a=(i+.5)*eighth,p=elevation(a,y,z);
    // Leave the seaward bays open around the blue star. A windbreak and
    // amber lights occupy the four leeward bays beyond the gallery.
    c.box(cedar,...p(0,13.137,2.131),1.786,1.04,.157,WOOD,0,a);
    c.box(navy,...p(0,13.683,2.147),1.886,.18,.273,WOOD,0,a);
    c.box(ice,...p(0,13.787,2.157),1.871,.084,.267,0,0,a);
    c.box(oak,...p(0,16.043,2.154),1.832,.443,.171,WOOD,0,a);
    if(i>=2 && i<=5) {
      c.box(glow,...p(0,14.812,2.128),1.612,2.12,.08,LAMP,0,a);
      c.box(ink,...p(0,14.828,2.203),.09,2.184,.096,WOOD,0,a);
      c.box(oak,...p(0,15.126,2.211),1.652,.09,.098,WOOD,0,a);
    }
    const rib=elevation(i*eighth,y,z);
    c.beam(cedar,rib(0,15.018,2.321),rib(0,16.337,3.629),.197);
    if(!c.compact)c.box(copper,...rib(0,14.998,2.319),.411,.208,.414,0,0,i*eighth);
  }
  for(const h of [3.6,7.1,10.4]) {
    const r=2.89-h*.068;
    c.box(ice,0,y+h+.99,z+r-.067,.97,.186,.341,STONE);
    c.box(slate,0,y+h-.988,z+r-.042,1.07,.214,.421,STONE);
    c.box(ink,0,y+h+.113,z+r+.072,.479,.108,.093,WOOD);
  }
}

// Match the four existing swept faces in frontierUplands. Give the eave
// a timber underside and a short course of curved blue tiles. All knees
// and the lattice stay above the 3.32 m headroom on the open crossing.
export function* summitJoinery(c:Craft) {
  const x=-3.12,z=-7.41,eave=4.38;
  for(let side=0;side<4;side++) {
    yield;
    const a=side*pi/2;
    const p=(u:number,y:number,r:number):Point=>
      [x+u*Math.cos(a)+r*Math.sin(a),y,z+r*Math.cos(a)-u*Math.sin(a)];
    const at=(t:number,w:number,offset:number):Point=>
      p(3.45*w*t,eave+1.84*(1-w)**2+.61*t*t*w*w+offset,3.45*w);
    const n=c.compact?6:12;
    for(let i=0;i<n;i++) {
      if (i%4===0) yield;
      const u=2*i/n-1,v=u+2/n;
      c.panel(ink,WOOD,at(u,1,-.222),at(v,1,-.222),at(v,1,-.046),at(u,1,-.046));
      c.panel(i%2?oak:cedar,WOOD,at(u,1,-.222),at(u,.5,-.201),at(v,.5,-.201),at(v,1,-.222));
      c.panel(ink,WOOD,at(u,.5,-.201),at(u,.5,0),at(v,.5,0),at(v,.5,-.201));
      // The underlying canopy is four linear strips. Follow its first
      // strip directly so the new tile lip cannot cut through at the join.
      c.panel(i%2?'#295787':'#22707b',TILE,at(u,1,.058),at(v,1,.058),at(v,.75,.068),at(u,.75,.068));
      c.panel(ice,0,at(u,1,-.04),at(v,1,-.04),at(v,1,.058),at(u,1,.058));
      if(i%2===0)c.beam(oak,at(u,1,-.202),at(u,.5,-.201),.111);
    }
    c.box(teal,...p(0,4.073,1.906),3.727,.153,.221,WOOD,0,a);
    c.box(trim,...p(0,3.748,1.911),2.884,.079,.143,0,0,a);
    for(const s of sides) {
      c.beam(cedar,p(s*1.905,3.469,1.91),p(s*1.113,4.097,1.91),.135);
      c.beam(ink,p(s*1.902,3.56,1.91),p(s*1.902,4.249,2.718),.145);
      c.box(vermilion,...p(s*1.751,3.972,1.907),.369,.232,.378,WOOD,0,a);
      for(const t of [0,1,2]) {
        const u=s*(.203+.371*t);
        c.box(t%2?vermilion:teal,...p(u,3.891,1.899),.246,.246,.129,WOOD,pi/4,a);
        if(!c.compact)c.box(trim,...p(u,3.891,1.972),.129,.129,.047,0,pi/4,a);
      }
    }
  }
  yield* pavilionBearings(c);
}

// The swept soffit is highest along the four hips. Seat a timber there
// on each post, over a transverse block and a flared, lacquered capital.
// Keep the lantern chain under the same timber, outside the open bays.
function* pavilionBearings(c:Craft) {
  for(const sx of sides)for(const sz of sides) {
    yield;
    const p=(u:number,y:number,v:number):Point=>[-3.12+sx*u,y,-7.41+sz*v];
    const [x,,z]=p(1.91,0,1.91);
    const corner=(i:number,upper:boolean):Point=>{
      const r=upper ? .194 : .117;
      return [x+(i===1||i===2?r:-r),upper?4.487:4.304,z+(i>=2?r:-r)];
    };
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      c.panel(vermilion,WOOD,corner(i,false),corner(i,true),corner(j,true),corner(j,false));
    }
    c.column(copper,x,4.49,z,.302,.082);
    c.beam(cedar,p(1.652,4.597,2.168),p(2.168,4.597,1.652),.17);
    c.beam(ink,p(1.645,4.695,1.645),p(3.18,4.695,3.18),.185);
    c.beam(trim,p(1.545,4.695,1.545),p(1.673,4.695,1.673),.099,0);
  }
}

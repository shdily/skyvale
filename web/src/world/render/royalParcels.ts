// Metres from the keep. The same setbacks are used by the facade builders,
// roof probes, the cloth/weather pass and the collision grid. No renderer
// dependencies here: travel and the atlas worker also read this plan.
export const ROYAL_PAVING=.105;
export const EAST=1,WEST=-1, BOTH=[WEST,EAST] as const;
export const CROSS=17, NORTH=-124, SOUTH=95, RAMPART=131;

export interface Arch {
  x:number; z:number; side:boolean; span:number; depth:number;
  spring:number; rise:number; height:number; kind:'main'|'outer'|'inner'|'hall';
}
const south:Arch={x:0,z:SOUTH,side:false,span:20,depth:6,spring:9.1,rise:6.3,height:20.2,kind:'main'};
export const ARCHES:Arch[]=[south];
for(const s of BOTH){
  ARCHES.push(
    {x:s*RAMPART,z:CROSS,side:true,span:13,depth:4.4,spring:6.2,rise:4.1,height:13.4,kind:'outer'},
    {x:s*64,z:NORTH,side:false,span:12,depth:4.1,spring:5.9,rise:3.9,height:12.4,kind:'outer'},
    {x:s*50,z:CROSS,side:true,span:12,depth:3.6,spring:5.6,rise:3.8,height:10.5,kind:'inner'},
    {x:s*31,z:-56,side:false,span:10,depth:3.6,spring:6,rise:4.2,height:12,kind:'inner'},
  );
}
export const CITY_WALLS:{x:number;z:number;w:number;d:number;h:number}[]=[
  {x:0,z:NORTH,w:116,d:3.2,h:11.6},
];
export interface Bastion {x:number;z:number;r:number;h:number;spire:number}
export const BASTIONS:Bastion[]=[];
for(const s of BOTH){
  CITY_WALLS.push(
    {x:s*70.5,z:SOUTH,w:121,d:3.6,h:9.1},
    {x:s*100.5,z:NORTH,w:61,d:3.2,h:11.6},
    {x:s*RAMPART,z:-56.75,w:3.2,d:134.5,h:10.8},
    {x:s*RAMPART,z:59.25,w:3.2,d:71.5,h:9.1},
  );
  for(const [x,z,r,h,spire] of [
    [16.6,SOUTH,6.4,23,15],[76,SOUTH,4.7,14,0],[RAMPART,SOUTH,6.8,18,15],
    [RAMPART,57,4.5,13,0],[RAMPART,-38,5.1,17,10],[RAMPART,-83,4.6,15,0],
    [RAMPART,NORTH,6.6,24,16],[94,NORTH,4.8,16,0],[34,NORTH,5.7,20,12],
  ])BASTIONS.push({x:s*x,z,r,h,spire});
}

export interface Hall {
  x:number; z:number; w:number; d:number; h:number; crown:number;
  name:'library'|'sanctum'; tint:string; cap:string;
}
export const ACADEMY:Hall={
  x:95,z:-64,w:39,d:35,h:17.6,crown:42,name:'library',tint:'#268890',cap:'#226579',
};
export const SANCTUM:Hall={
  x:0,z:-98,w:44,d:30,h:23,crown:60,name:'sanctum',tint:'#a44168',cap:'#553e88',
};
export const HALLS=[ACADEMY,SANCTUM];
export function hallPortal(h:Hall):Arch {
  const arch=h.name==='library'?[11,6.4,4.7]:[13,8.6,6.2];
  return {x:h.x,z:h.z+h.d/2,side:false,span:arch[0],depth:1.2,spring:arch[1],rise:arch[2],height:h.h,kind:'hall'};
}
export const SKY={x:-96,z:-73};
export const CONSERVATORY={x:-96,z:CROSS};
export const TILT_YARD={x:97,z:CROSS};
export const QUADRANTS=Array.from({length:4},(_,i)=>Math.PI*(.25+i*.5));

export interface Mansion {
  x:number;z:number;w:number;d:number;h:number;rise:number;style:'baron'|'attic'|'guild'|'inn'|'forge';
  wall:string;tile:string;accent:string;
}
const v=(x:number,z:number,w:number,d:number,h:number,rise:number,
  style:Mansion['style'],wall:string,tile:string,accent:string):Mansion=>({x,z,w,d,h,rise,style,wall,tile,accent});
export const HOUSES=[
  // South promenade. The guilds face their workshops across the flagged stone.
  v(-29,60,13,11,10,6,'baron','#fce9cd','#404479','#893648'),
  v(-47,60,16,10,8,7,'inn','#fbd9a3','#324d86','#b44b39'),
  v(27,60,11,10,7,5,'attic','#f2c895','#bf5240','#654155'),
  v(43,60,16,10,11,6,'guild','#f9ebdc','#285679','#227785'),
  v(-33,83,17,11,9.8,6.2,'guild','#f7d9c1','#287575','#be5a39'),
  v(-52,84,12,10,7.9,4,'forge','#d5b8ae','#763e57','#475369'),
  v(34,82,19,11,9,5.7,'inn','#ffe5b8','#773757','#2b5763'),
  v(52,82,12,12,12,6,'baron','#eee0ca','#365689','#a44142'),
  v(-86,81,15,14,8,7,'attic','#ffd8aa','#ab4e38','#516875'),
  v(-109,83,21,12,11.6,6.4,'baron','#dfdedd','#34527d','#9d655f'),
  v(93,82,19,11,12,5.8,'guild','#efd7af','#453d78','#ab3a57'),
  v(112,81,12,13,7,4.7,'attic','#ecc0a2','#be5840','#516875'),
  v(-89,53,15,11,11,5.1,'guild','#cbe1d1','#235867','#44675f'),
  v(-111,55,16,13,8,6,'inn','#f7e5ba','#b26238','#358188'),
  v(85,53,15,11,8.2,4.4,'forge','#e6c6a4','#284263','#b44332'),
  v(110,55,18,12,10,7,'attic','#eedec3','#8c3446','#a24e3d'),
  // Four ward kitchens at the library crossing, a pair of rear lodgings.
  v(-110,-28,15,13,12,8,'baron','#efdebc','#604987','#326b92'),
  v(-82,-27,13,12,9,6.2,'attic','#ecd7ae','#477559','#983964'),
  v(81,-28,14,12,11,5.6,'inn','#d5dbdb','#366282','#3c4e88'),
  v(112,-30,14,11,8,6,'forge','#c9a99b','#6d344b','#ad492a'),
  v(-108,-108,17,12,10,7,'guild','#d1d5d7','#24496e','#be7b35'),
  v(90,-106,15,15,12,8,'baron','#f4e3b8','#2d6276','#b24953'),
  v(110,-106,15,12,8,6,'inn','#e1caae','#a94457','#2c6980'),
];
export const facing=(house:Mansion)=>house.z>70?-1:1;

// Paths remain at least 4 m wide between the trunks and stonework. Keep the
// south approach and the two axes clear of handles and lamp posts.
export const TREE_SHAPE={
  coral:{reach:4.6, height:11.2, crown:4.38, radius:1.21},
  gold:{reach:3.9, height:9.7, crown:3.94, radius:1.08},
  jade:{reach:3.59, height:9.1, crown:3.54, radius:1.04},
  iris:{reach:4.4, height:10.7, crown:4.18, radius:1.12},
  pine:{reach:1.72, height:8.6, crown:1.32, radius:1.27},
};
export type TreeKind=keyof typeof TREE_SHAPE;
// Larger crowns frame a vista, clipped evergreens mark changes of direction.
// Ordinary traffic and the falconry course share both central through lanes.
export const CITY_TREES:[number,number,TreeKind][]=[
  [-16.8,59,'coral'],[15.3,59,'coral'],[-14,76,'jade'],[15,77,'gold'],[-19,82,'pine'],[20,84,'pine'],
  [-74,78,'gold'],[75,77,'jade'],[-98,72.5,'pine'],[121,68,'coral'],
  [-119,39,'jade'],[-71,34,'iris'],[-72,-12,'jade'],[-119,-11,'gold'],[-73,-49,'jade'],
  [-120,-52,'gold'],[-74,-95,'iris'],[-83,-111,'gold'],
  [74,38,'coral'],[119,40,'jade'],[73,-9,'gold'],[118,-12,'iris'],[74,-98,'jade'],
  [104,-90,'coral'],[121,-89,'gold'],[-16,-75,'iris'],[16,-75,'iris'],
  [-54,-107,'gold'],[54,-101,'jade'],[-32,-104,'jade'],[34,-107,'gold'],
  [-25,-87,'pine'],[26,-87,'pine'],[-24,-111,'pine'],[24,-111,'pine'],
  [-89,-15,'pine'],[-106,-15,'pine'],[89,-15,'pine'],[106,-15,'pine'],
  [-123,82,'pine'],[122,81,'pine'],[-121,-108,'pine'],[121,-107,'pine'],
];
for(const s of BOTH) {
  CITY_TREES.push(
    [s*26,101,'coral'],[s*31,100,'jade'],[s*38,101,'gold'],[s*43,99,'pine'],
    [s*19,64,'pine'],[s*11.5,61.5,'pine'],[s*37,39,'pine'],[s*42,34,'jade'],
    [s*41,2,'coral'],[s*32,-11,'jade'],[s*41,-28,'iris'],[s*32,-35,'gold'],
    [s*54.8,33,'pine'],[s*55,3,'pine'],[s*55,-16,'pine'],[s*55,-45,'pine'],
    [s*72,55,'pine'],[s*71,-18,'pine'],[s*72,3,'pine'],
    [s*45,-62.5,'pine'],[s*13,-62.3,'pine'],[s*15.8,-117.58,'jade'],
  );
}
export const CITY_LAMPS=[
  [-26,68],[26,68],[-8,87],[8,87],[-22,74],[23,74],[-56,61],[56,60],[-70,75],[70,75],
  [-58,-8],[58,-8],[-57,-36],[57,-36],[-68,-81],[68,-81],[-68,-106],[68,-106],
  [-11,102],[11,102],[-121,67],[81,61],[-81,61],
  [-32,-74],[32,-74],[-8,-78],[8,-78],[-101,-40],[102,-42],[-76,44],[76,44],
];
export const PERGOLAS=[-44,44];
export const ROYAL_COVERS=[
  ...ARCHES.map(g=>({x:g.x,z:g.z,w:g.side?g.depth:g.span,d:g.side?g.span:g.depth,h:g.height})),
  ...HALLS.map(({x,z,w,d,h})=>({x,z,w,d,h})),
  ...PERGOLAS.map(x=>({x,z:-97,w:9,d:28,h:8})),
  {...CONSERVATORY,w:35,d:20,h:13},
];

// A single source of truth for pillars, aisle widths and pieces of furniture.
export const READING_DESKS=[[84,-57],[106,-57],[84,-68],[106,-68]];
export const LIBRARY_ROWS=[-53,-64,-75];
export const PETAL_BEDS=[[-108,4],[-84,4],[-108,30],[-84,30]];
export const SKY_SPIRES=[[-114,-79],[-78,-79],[-82,-54],[-110,-54]];
export const ORRERY_R=7.8;
export const WARDENS=[[-120,17],[-72,17]];
export const ARENA_POSTS=QUADRANTS.flatMap(a=>[-1,1].map(sign=>{
  const angle=a+sign*.47;
  return [TILT_YARD.x+19.8*Math.sin(angle),TILT_YARD.z+19.8*Math.cos(angle)];
}));
export const PAVILION_POSTS=PERGOLAS.flatMap(x=>BOTH.flatMap(s=>
  [-85,-93,-101,-109].map(z=>[x+s*3.6,z])));
export const GLASS_RIBS=[-16,-8,0,8,16];

// Open fronts fill the setback beyond a shop's awning. They are low enough
// to see over from the central lane and are away from the through line.
export type Trade = 'buns'|'post'|'tangerines'|'armour'|'porcelain'|'books'|'silk'|'ink';
export interface Bazaar { x:number; z:number; front:-1|1; trade:Trade; cloth:string; }
const booth=(x:number,z:number,front:-1|1,trade:Trade,cloth:string):Bazaar=>({x,z,front,trade,cloth});
export const BAZAAR=[
  booth(-33.2,66.76,1,'porcelain','#254d87'), booth(-42.3,66.23,1,'buns','#c4332d'),
  booth(-53.6,75.44,-1,'post','#b1203f'), booth(-27.6,76.04,-1,'silk','#15797f'),
  booth(38.4,66.58,1,'books','#287675'), booth(30.2,75.26,-1,'buns','#b82239'),
  booth(54.2,74.67,-1,'ink','#512751'),
  booth(-87.8,61,1,'silk','#4a387b'), booth(-116,63.48,1,'porcelain','#307881'),
  booth(-103.4,75.54,-1,'tangerines','#166756'),
  booth(89.31,60.69,1,'armour','#233f73'), booth(103.91,62.69,1,'tangerines','#c14238'),
  booth(87.5,75.34,-1,'ink','#862460'), booth(115.47,72.27,-1,'post','#ba2335'),
  booth(77,-20.28,1,'silk','#3a497b'), booth(115.73,-22.77,1,'armour','#285078'),
  booth(-115.1,-19.98,1,'buns','#c04a37'), booth(-78.54,-19.57,1,'books','#18766f'),
];

// Flowering shrubs break the long runs of bare defensive wall. Keep the
// central avenue and lateral posterns aligned between these beds.
export const BORDERS=BOTH.flatMap(s=>[
  {x:s*31,z:99,w:16.8,d:1.96}, {x:s*32,z:51.15,w:14.92,d:1.82},
  {x:s*44.8,z:-18,w:2.07,d:10.16}, {x:s*54.4,z:-28,w:2.19,d:11.86},
  {x:s*53.97,z:25,w:1.96,d:9.76}, {x:s*21,z:-61.5,w:10.91,d:1.86},
  {x:s*33.61,z:-94.51,w:2.25,d:11.29}, {x:s*101,z:-116.5,w:12.65,d:1.71},
]);

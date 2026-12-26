// All dimensions are in metres about the bell tower crossroads. The plan
// stays independent of Three: the route planner needs it before any GPU work.
export const TOWN_BOUNDS={ minX:-162, maxX:80, minZ:-75, maxZ:75 } as const;
export const GUILD={ x:-82,z:-31,w:32,d:28,h:13 };
export const GLASSHOUSE={ x:-135,z:-40,w:34,d:32,h:11 };
export const INN={ x:61,z:-30,w:21,d:24,h:6.75 };
export const PRESS={ x:-129,z:56,w:20,d:18,h:7.35 };
export const COACH={ x:62,z:23,w:24,d:18,h:7 };
export const BANDSTAND={ x:0,z:63,w:24,d:16,h:8.2 };
export const TOWN_COVERINGS=[GUILD,GLASSHOUSE,INN,PRESS,COACH,BANDSTAND];

export const CANAL={ west:-113,east:-53,north:35,south:44,span:16 };
export const BRIDGES=[{x:-104,w:4.6},{x:-82,w:7.2}];
// A low arched crossing. Both surface and controller use this same profile.
export function bridgeRise(z:number) {
  const q=(z-(CANAL.north+CANAL.south)/2)*2/CANAL.span;
  return .94*Math.max(0,1-q*q);
}
export const bridgeMin=(CANAL.north+CANAL.south-CANAL.span)/2;
export const bridgeMax=bridgeMin+CANAL.span;
export function bridgeAt(x:number,z:number) {
  if(z<bridgeMin||z>bridgeMax)return false;
  return BRIDGES.some(b=>Math.abs(x-b.x)<=b.w/2);
}

export const TOWN_LOTS=[
  // roof, x, z, width, depth, wall, peak, paint, glazed tiles, accents
  ['lean', -146,-65,16,10,7,4,'#ffe285','#dd4d29','#b34226'],
  ['belfry',-123,-65,13,11,9.7,6.5,'#c5efbb','#23969c','#54974c'],
  ['gambrel',-104,-60,12,15,11,5.6,'#ffa68d','#e04844','#4372a8'],
  ['fan', -62,-62,14,13,9.2,5.3,'#fbaa8d','#225d9b','#da5346'],
  ['gambrel',-40,-62,13,13,10,5,'#ffdf86','#ce3e61','#93432c'],
  ['belfry',-23,-60,14.4,17,8.7,7,'#b4edc4','#168e78','#3c72ae'],
  ['lean', -6,-61,12,13,10.6,4.3,'#f9aac2','#af4474','#cb446d'],
  ['oven', 12,-61,19,16,9.4,6.1,'#ffd188','#df4231','#cc4633'],
  ['fan', 34,-62,15.5,15,11.7,5.85,'#94d8e7','#2968a3','#bf475b'],
  ['cross',63,-60,20,17,11.3,5.9,'#f3b4a4','#e75132','#227f8b'],
  ['lean',-101,18,17,13,7.6,5.2,'#f5cb7e','#ce5535','#298467'],
  ['gambrel',-65,16,14,12,10.4,5.5,'#b8cdff','#604091','#d74771'],
  ['cross',-98,59,18,14,8.8,6.25,'#b9e5da','#ce453a','#33846a'],
  ['mill',-66,58,16,18,11.8,7.1,'#ffc476','#168e92','#15779b'],
  ['fan',-41,61,14,13,9.25,4,'#fca5a9','#c83462','#984536'],
  ['cross',-24,60,14,17,10.7,6,'#9dd5f6','#235da5','#be437a'],
  ['lean',23,63,14,15,9.5,5.5,'#c8eab2','#1e8a75','#e4644d'],
  ['belfry',41,61,13.5,16,10.9,6.4,'#ffdb8f','#ca4352','#297b97'],
  ['gambrel',63,57,20,18,8,5,'#f7a3a9','#9f4069','#bd643d'],
  ['cross',-148,59,14.5,13,7.1,5.8,'#ffe7b5','#e5562d','#95442e'],
] as const;
export type Lot=typeof TOWN_LOTS[number];
export const TOWN_HOUSES=TOWN_LOTS.map(([roof,x,z,w,d,h,rise,coat,tile,accent])=>
  ({roof,x,z,w,d,h,rise,coat,tile,accent,face:z<0?1:-1}));
export type TownHouse=typeof TOWN_HOUSES[number];

// Foliage has an upper volume of its own. A person or companion may pass
// under the lower leaves but a raised lens will shorten before the canopy.
export const FRUIT_TREES=[
  [-153,15,1],[-142,13,.79],[-119,11,.9],[-124,22,.8],
  [-149,27,.86],[-155,38,.83],[-141,40,.91],[-121,36,1],
] as const;
export const FLOWERING_TREES=[
  [-154,-9,.91],[-116,-9,.87],[-154,-52,.76],[-114,-50,.88],
  [-52,-25,.83],[-49,-59,.89],[-32,-46,.69],[28,-47,.72],
  [45,-47,.83],[76,-48,.85],[74,40,1],[-98,-9,.75],
  [-48,47,.73],[-16,48,.81],[16,48,.75],[43,45,.72],[-52,68,.7],
  [-110,55,.83],[-113,22,.83],
] as const;
export const LAMPOSTS=[
  [-158,-6],[-158,6],[-113,-6],[-113,6],[-51,-6],[-51,6],
  [-89,-6],[-75,6],[-14,-39],[25,-39],[-27,39],[26,39],
  [-86.6,30],[-77.4,49.4],[51,-43],[51,41],[61,38],
] as const;
export const BASKETS=[[-146,18],[-149,34],[-121,20],[-142,44],[-116,32]] as const;
export const BOX_HEDGES=[
  [-158,28,1.4,37],[-151,8,15,1.5],[-119,7,9,1.6],[-116,17,1.3,15],
  [-153,-13,1.55,12],[-117,-15,1.55,9],
  [-131,-70,1.2,7],[75,-35,1.5,22],[77,22,1.5,30],
  [35,48,11,1.5],[-34,49,10,1.5],
] as const;
export const BENCHES=[
  [-10,51],[10,51],[-19,-46],[32,-46],[-149,-18],[-121,-18],[-97,31],
  [55,38],[67,38],
] as const;
export const STREET_SEALS=[
  [-135,0,4.8],[-82,0,5.6],[61,0,4.6],[0,46,4.2],[-135,29,4.7],
] as const;
export const BALLOON={x:-82,z:-61};
export const WHEEL={x:-66,z:45.25,r:5.1};
export const EAST_POST=76;

// Roof signs have a separate air envelope. The small carving under a ridge
// never blocks the door below. Y is the foot of each sign in local metres.
export const ROOF_SIGNS=[
  ['flower',36,-22,11.53,3.8,6.88],['perfume',24,-20,8.49,2.71,6.26],
  ['pears',-23,-21,10.84,3.57,5.99],['tonic',-23,21,15.64,2.89,5.05],
  ['bun',23,20,12.38,3.59,4.46],['spool',34,22,13.04,3.35,5.44],
  ['tart',12,-60,14.58,5.69,7.8],['shears',-65,15,15.49,4.72,8.22],
  ['harp',23,63,14.11,3.54,6.47],['grain',-66,57,18.21,4.04,7.85],
  ['leaf',-23,-60,15.84,4.3,6.53],['dyes',-101,18,12.09,3.98,5.94],
] as const;

// World-scale spring decorations share the four frames with travel probes.
export const SPRING_FRAMES=[59,-54,-105,-134] as const;
export const BLOSSOM_PLOTS=[
  // x, z, height multiplier, peach / red plum / citrus
  [71,-10,.92,0],[73.9,-13,.72,2],[49,-9,.72,1],[48,-13,.82,2],
  [68,9,.81,0],[71,8,.61,2],[47,11,.87,1],
  [-61,-8,.89,0],[-65,-6.1,.64,2],[-71,-11,.83,1],
  [-91,-11,.97,0],[-92.8,-7.75,.71,2],[-107,-10,.82,1],
  [-107,-43,1.1,0],[-111,-40,.75,2],[-108,-29,.87,1],
  [-112,-31,.73,0],[-58,-46,1,0],[-61,-49,.76,2],
  [-156,-19,1,1],[-158,-26,1.1,2],[-157,-32,.92,0],[-157,-45,.92,1],
  [-114,-27,.74,1],[-158,-58,.77,2],[-113,-56,.8,0],
  [-127,-11,.78,0],[-143.5,-10,.89,2],
  [-38,-48,.79,0],[-35,-35,.72,2],[-30,-34.5,.96,1],
  [1.7,-32.7,.78,0],[5.5,-34,.78,1],[37,-33.5,.84,0],[32,-32,.7,2],
  [46,-57,.94,2],[49,-62,.74,0],[70,-45.8,.72,0],
  [-67,33,.74,2],[-111,32,.74,0],[-56,32,.73,1],
  [-110,64,.93,0],[-114,62,.88,2],[-76.8,54,.7,1],
  [-86,62,.79,2],[-83,71,.89,0],[-70,71,.77,2],
  [-46,38,.71,0],[-42,47,.77,2],[-11,32,.84,1],[-7,34,.78,2],
  [12,34,.7,0],[18,34,.88,2],[39,34,.78,1],[47,34,.68,2],
  [49,45,.73,1],[48.1,48.7,.71,2],[76,47,.77,0],
  [-143,47,.74,0],[-131,11,.71,2],[-149.3,38,.8,0],
] as const;
export const SPRING_CARTS=[
  // Face the lane, leaving both shoulders free for the travelling party.
  [-102,-11,1,'flowers'],[-61,-33,1,'fish'],[-53,24,-1,'knots'],
  [-12,-33,1,'candy'],[19,-33,1,'flowers'],[23,33,1,'fish'],
  [38,-47,1,'candy'],[50,35,1,'knots'],[-62,71,-1,'flowers'],
] as const;

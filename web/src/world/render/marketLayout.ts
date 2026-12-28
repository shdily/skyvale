import { addTownSolids } from './townSolids';
import { TOWN_BOUNDS, bridgeAt, bridgeRise } from './townPlan';
export { TOWN_BOUNDS, TOWN_COVERINGS } from './townPlan';

/** All shop, awning, step and sign positions use metres east / south of the
 * market cross. The gate to the old world is the east end of the street. */
export const MARKET = { x:-290, z:124, y:39.12, halfX:48, halfZ:37 } as const;
// Four storeys put the lower edge of the dial above the pitch of the
// northeastern row of houses as seen from the harbour meadow.
export const BELL_LIFT = 24;
export const BELL_TOP = BELL_LIFT+30.5;

export type ShopStyle = 'gable' | 'hip' | 'dormer' | 'arcade' | 'tower' | 'twin';
export interface Shop {
  x:number; z:number; w:number; d:number; h:number;
  style:ShopStyle; coat:string; tile:string; trim:string;
}
// Widths and depths are full dimensions. Both shop rows face the plaza.
export const SHOPS:Shop[] = [
  {x:-36,z:-21,w:11,d:11,h:10.1,style:'tower',coat:'#ffeab2',tile:'#ec5438',trim:'#287ca4'},
  {x:-23,z:-21,w:11,d:10,h:7.7,style:'twin',coat:'#91e3cf',tile:'#15949a',trim:'#e3673f'},
  {x:-10.5,z:-20,w:9,d:11,h:9,style:'arcade',coat:'#f9a5be',tile:'#ab3760',trim:'#548cbe'},
  {x:11.5,z:-21,w:10,d:12,h:11.4,style:'dormer',coat:'#ffca64',tile:'#d8454f',trim:'#89375b'},
  {x:24,z:-20,w:10,d:11,h:6.6,style:'hip',coat:'#88d8e7',tile:'#158b83',trim:'#dc4829'},
  {x:36,z:-22,w:10,d:12,h:8.7,style:'gable',coat:'#ffda8c',tile:'#ec572c',trim:'#996032'},
  {x:-36,z:20,w:11,d:11,h:8.4,style:'hip',coat:'#f4b5a5',tile:'#df3a4c',trim:'#187c72'},
  {x:-23,z:21,w:11,d:12,h:11.4,style:'gable',coat:'#9ed5fc',tile:'#2174aa',trim:'#b13e48'},
  {x:-10,z:21,w:10,d:10,h:6.6,style:'dormer',coat:'#ffdb83',tile:'#c45826',trim:'#1a8797'},
  {x:23,z:20,w:11,d:11,h:9.2,style:'arcade',coat:'#b2ebad',tile:'#b34685',trim:'#147e74'},
  {x:36,z:22,w:10,d:12,h:10.2,style:'twin',coat:'#ffaa8d',tile:'#2378a7',trim:'#c75043'},
];

export type Goods = 'fruit' | 'pots' | 'loaves' | 'flowers' | 'silk' | 'bottles';
export const STALLS: {x:number;z:number;dye:string;stock:Goods}[] = [
  {x:-34,z:-9,dye:'#356aab',stock:'pots'}, {x:-25,z:-9,dye:'#dc4545',stock:'fruit'},
  {x:-16,z:-9,dye:'#cf752c',stock:'loaves'}, {x:-7,z:-9,dye:'#386f66',stock:'flowers'},
  {x:7,z:-9,dye:'#8c558f',stock:'silk'}, {x:16,z:-9,dye:'#df4951',stock:'fruit'},
  {x:25,z:-9,dye:'#278e8b',stock:'bottles'}, {x:34,z:-9,dye:'#ed8b26',stock:'flowers'},
  {x:-34,z:9,dye:'#1d8d8d',stock:'silk'}, {x:-25,z:9,dye:'#af4770',stock:'bottles'},
  {x:-16,z:9,dye:'#378966',stock:'fruit'}, {x:16,z:9,dye:'#4388ac',stock:'pots'},
  {x:25,z:9,dye:'#f28227',stock:'loaves'}, {x:34,z:9,dye:'#bc3c57',stock:'silk'},
];
export function stallSign({x,z}:typeof STALLS[number]){
  return {x:x+2.87,y:3.065,z:z-Math.sign(z)*3.45};
}
export const LINDENS = [[-43,-11],[-43,11],[-17,32],[-22,-32],[11,-32],[28,32],
  [44,29],[43,-30],[14,21],[-9,10],[-42,32]] as const;

const citizen = (name:string, x:number, z:number, yaw:number, line:string) =>
  ({name, x:MARKET.x+x, z:MARKET.z+z, yaw, line});
export const MARKET_PEOPLE = [
  citizen('栀子 · 花铺',34,-9.6,0,'欢迎来归帆集！钟楼下的花，都是从晚霞台地带来的。'),
  citizen('晴茉 · 调香师',25,-9.6,0,'白瓶里装着松针和橙花。下雨的时候，香味会更浓。'),
  citizen('阿梨 · 果商',16,-9.6,0,'黄的是日穗高原的梨，红的是山口的苹果。挑个最甜的吧！'),
  citizen('云绡 · 织工',7,-9.6,0,'看看头顶这些小帆旗，家家都绣了自己的花纹。'),
  citizen('春棠 · 园丁',-7,-9.6,0,'沿着钟楼前的路往南走，能看到喷泉和茶亭。'),
  citizen('麦奇 · 面包师',-16,-9.6,0,'刚出炉的蜂蜜面包，趁热掰开才香。'),
  citizen('江叔 · 陶匠',-34,-9.6,0,'这批青釉杯用了河床里的细泥，每一只开片都不同。'),
  citizen('蓝靛 · 染匠',-34,9.6,Math.PI,'蓝布上那一圈圈白纹，照着月贝湾的浪画的。'),
  citizen('杜衡 · 药师',-25,9.6,Math.PI,'走远路前先歇歇脚。西北边山路长，雪线以上记得添件衣裳。'),
  citizen('桃生 · 农夫',-16,9.6,Math.PI,'从农场到这儿要翻两道坡，趁着晨雾出发刚刚好。'),
  citizen('余陶 · 学徒',16,9.6,Math.PI,'师父的店在街那头，我做的第一批花瓶今天也摆上了！'),
  citizen('桂酥 · 糕点师',25,9.6,Math.PI,'沿街闻到的肉桂香就是从这里飘出去的。'),
  citizen('织秋 · 裁缝',34,9.6,Math.PI,'新到的布料都在这排花棚下，紫色那卷留给了王城的客人。'),
  citizen('朝露 · 信使',39,-3.9,-1.15,'穿过东门沿着石路下山，就能回听风原野。'),
  citizen('澄音 · 钟表匠',2.8,-14.5,-.47,'听，钟楼里的齿轮还在走。每到集日，我都上去校准一次。'),
  citizen('竹溪 · 茶娘',2,20.2,Math.PI,'茶亭四面通风，坐在这里就能看见整条集市。'),
  citizen('谷雨 · 旅人',-4.3,6.4,1.26,'我一路从东边的云冠王城来，这里总算能歇脚了。'),
  citizen('灯舟 · 货郎',-24.2,-4.4,Math.PI,'风从海上来，听见檐下的铃铛响了吗？'),
];


// The first six posts also host expedition activities. Keep these IDs stable
// across saves and leave a clear standing spot in front of each visitor.
export const TOWN_NEIGHBORS = [
  citizen('茉芽 · 孵育师',-132,-19,0,'别惊动叶巢里的小家伙。看见蛋壳透出微光时，记得和伙伴一起回来。'),
  citizen('格里 · 行会长',-79,-23,0,'商会有新委托。厅后的邮艇一装满货，就会把包裹送去各地。'),
  citizen('青禾 · 果园主',-135,17,Math.PI,'轻轻托起一只蜜梨，梗自己脱落就熟了。南边棚里正榨第一缸梨汁。'),
  citizen('织汐 · 染织师',-79,21,Math.PI,'水车把渠水送进染缸。看桥边晾的布，这一抹蓝要染上七遍。'),
  citizen('禾音 · 驿站长',61,-12,0,'欢迎到归帆集！沿彩旗穿过老街，就能找到商会。温室还要再往西走。'),
  citizen('松露 · 糕点师',12,-47,0,'面团在炉火旁醒一夜。清早揉进新收的梨丁，刚出炉的味道能飘过钟楼。'),
  citizen('穗满 · 花房学徒',-125,-14,-1.16,'温室有两扇门。走过叶巢，北门外的种子铺还在开着。'),
  citizen('眠茶 · 守巢人',-138,-33,.68,'天冷时我会推开顶窗晒晒太阳。簇成一团的嫩叶，也能给精灵蛋保暖。'),
  citizen('杉舟 · 飞艇领航员',-87,-51,2.25,'吊篮已经系稳了。两根缆绳都得拉紧，才不怕山风转向。'),
  citizen('夏汀 · 验货员',-98,-5.3,.74,'商会记录的每一艘货船都有自己的旗色。你的家乡挂哪一面旗呢？'),
  citizen('桑果 · 酿造师',-125,50,-2.47,'压榨前先把碰伤的果子挑出来。留下的果渣会送回园子堆肥。'),
  citizen('阿塔 · 木匠',-88,51,2.61,'桥板晒干后才上漆。我又加固了两边的扶手，驮满布的伙伴也能放心过桥。'),
  citizen('琉砂 · 颜料商',-73.4,22.5,-2.18,'左边一缸是靛蓝，右边是茜红。猜猜混在一起会是什么颜色？'),
  citizen('音栞 · 乐师',-4,59,.53,'乐台顶上的木肋像贝壳一样弯。站这儿唱，最后一排也听得清。'),
  citizen('弦冬 · 听众',5,46,-2.38,'钟楼报时前，乐师会先试几段音阶，路过的精灵都跟着摇摆。'),
  citizen('洛安 · 车夫',57,10,.82,'马厩里备着换洗的缰绳，赶路的车就停在对面的驿站。'),
  citizen('雪松 · 药草师',-24,-47,.64,'花房送来的薄荷不能暴晒。先挂在阴凉处，再和干花包进小布袋。'),
  citizen('羽庭 · 旅店掌柜',56,-25,1.23,'寄存的行李放在柜台边。听到东门的风铃，就知道邮车到了。'),
  citizen('春栗 · 果篮小贩',-144,26,1.27,'果子要一层一层码好。送到烘焙巷最东边的那只篮子，是今天最甜的一批。'),
  citizen('麦音 · 抄谱师',27,49,-1.75,'每年秋天，集市的乐队都要为收获节写一首新曲。你也带伙伴来听吧。'),
];

// Broad ground contacts and elevated solids are separate. Walking under an
// awning is allowed, but a lens above the player cannot pass through it.
interface Volume {x:number; z:number; w:number; d:number; bottom:number; top:number}
const solids:Volume[]=[];
function volume(x:number,z:number,w:number,d:number,top:number,bottom=0){
  solids.push({x,z,w:w/2,d:d/2,top,bottom});
}
for(const {x,z,w,d,h,style} of SHOPS){
  const face=z<0?1:-1;
  if(style==='arcade'){
    volume(x,z-face*(d*.5-.32),w,.64,4.7);
    for(const side of [-1,1]){
      volume(x+side*(w*.5-.18),z,.36,d,4.7);
      volume(x+side*(w*.5-.6),z+face*(d*.5-.35),.65,.65,4.7);
      volume(x+side*(w*.5-.87),z,1.1,d-3,2.7);
      volume(x+side*2.1,z,.7,.7,4.42,3.35);
      volume(x+side*(w*.5-1.29),z+face*(d*.5-.35),1.72,.4,4.5,2.85);
    }
    volume(x,z-face*2.4,5.3,1.3,1.35);
    volume(x,z,w+.45,d+.7,h,4.23);
  }else volume(x,z,w+.5,d+.65,h);
  volume(x,z,w+1.72,d+(style==='dormer'?2.1:1.8),h+(style==='tower'?9.1:5.4),h-.34);
  volume(x,z+face*(d/2+.37),w,.88,h,3.58);
  if(style!=='arcade')volume(x,z+face*d*.5,w*.62+.32,2.91,4.7,3.35);
}
for(const cart of STALLS){
  const {x,z,stock}=cart;
  const emblem=stallSign(cart);
  volume(emblem.x,emblem.z,.24,1.28,3.95,2.44);
  volume(emblem.x,emblem.z+Math.sign(z)*.45,.24,2.44,3.81,3.61);
  const side=Math.sign(z);
  const counter=z-side*1.16;
  volume(x,counter,5.29,1.25,1.52);
  // Leave a line of sight between the two displays at eye level.
  const high=stock==='flowers'?2.43:stock==='pots'?1.91:stock==='bottles'?2.12:2;
  for(const i of [-1,1]) {
    volume(x+i*1.57,counter,1.54,1.26,high,1.12);
    volume(x+i*2.36,z-side*1.875,.55,.55,3.44,2.6);
  }
  volume(x,z,6.94,5.4,4.78,3.04);
  for(const i of [-1,1])for(const j of [-1,1])volume(x+i*2.87,z+j*1.87,.3,.3,3.65);
}
for(const [x,z] of LINDENS) {
  volume(x,z,1.87,1.87,1);
  volume(x,z,.69,.69,5.2);
  volume(x,z,6.38,6.25,8.76,3.12);
}
export const TEA_POSTS = Array.from({length:8},(_,i)=>{
  const a=(i+.5)*Math.PI/4;
  return [3+6.1*Math.sin(a),22+6.1*Math.cos(a)] as const;
});
for(const [x,z] of TEA_POSTS){
  volume(x,z,.83,.83,5.7);
  volume(3+(x-3)*.79,22+(z-22)*.79,.91,.91,4.98,3.3);
}
volume(3,22,14.6,14.6,11.95,5);
volume(3,23.8,4.5,1.5,1.32);
volume(0,-24,8.58,8.91,BELL_TOP);
volume(0,-24,6.43,9.43,5.67,4.17);
volume(0,-24,10.4,10.4,BELL_TOP,9.86);
volume(0,-24,11.2,11.2,BELL_TOP,22.38+BELL_LIFT);
volume(-32,32,6.5,6.5,17.1);
volume(-32,28.68,12,1.68,17.5,4);
volume(0,9.7,5.34,5.34,4.1);
for(const z of [-6.1,6.1])volume(43,z,2.22,2.22,11.6);
volume(43,0,4.8,16.18,13.78,6.3);
volume(43,0,6.15,3.92,11.14,7.17);
for(const z of [-7.51,7.51])volume(44.99,z,.65,1.31,8.4,2.94);
export const FESTOONS = [-38.5,-20.5,-3,11.5,29.5] as const;
for(const x of FESTOONS) {
  for(const z of [-6.3,6.3]) volume(x,z,.49,.49,7.97);
  volume(x,0,.88,12.6,8,5.19);
}

addTownSolids(volume);

// Most movement probes are nowhere near a town. Inside, a small fixed grid
// limits narrow-phase roof and wall tests to the current section of street.
const {minX,minZ,maxX,maxZ}=TOWN_BOUNDS;
const columns=Math.ceil((maxX-minX)/8),rows=Math.ceil((maxZ-minZ)/8);
const cells:Volume[][]=Array.from({length:columns*rows},()=>[]);
const col=(x:number)=>Math.max(0,Math.min(columns-1,Math.floor((x-minX)/8)));
const row=(z:number)=>Math.max(0,Math.min(rows-1,Math.floor((z-minZ)/8)));
for(const box of solids){
  for(let i=col(box.x-box.w);i<=col(box.x+box.w);i++)
    for(let j=row(box.z-box.d);j<=row(box.z+box.d);j++)cells[i+j*columns].push(box);
}
function clearance(x:number,z:number,margin:number,flight:boolean,y?:number){
  x-=MARKET.x; z-=MARKET.z;
  if(x<minX-margin || x>maxX+margin || z<minZ-margin || z>maxZ+margin)return -Infinity;
  let peak=-Infinity;
  for(let i=col(x-margin);i<=col(x+margin);i++)for(let j=row(z-margin);j<=row(z+margin);j++){
    for(const a of cells[i+j*columns]){
      if(Math.abs(x-a.x)>a.w+margin || Math.abs(z-a.z)>a.d+margin)continue;
      if(!flight && (y===undefined ? a.bottom>0 : y<MARKET.y+a.bottom-margin || y>MARKET.y+a.top+margin))continue;
      peak=Math.max(peak,a.top+MARKET.y);
    }
  }
  return peak;
}
export function hitsMarket(x:number,z:number,margin:number,y?:number){
  return clearance(x,z,margin,false,y)>-Infinity;
}
export function marketRoof(x:number,z:number,margin:number){
  return clearance(x,z,margin,true);
}
export function marketFloor(x:number,z:number){
  x-=MARKET.x;z-=MARKET.z;
  if(x<minX||x>maxX||z<minZ||z>maxZ)return;
  return MARKET.y + (bridgeAt(x,z)?bridgeRise(z):0);
}

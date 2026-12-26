/** All shop, awning, step and sign positions use metres east / south of the
 * market cross. The gate to the old world is the east end of the street. */
export const MARKET = { x:-290, z:124, y:39.12, halfX:48, halfZ:37 } as const;

export type ShopStyle = 'gable' | 'hip' | 'dormer' | 'arcade' | 'tower' | 'twin';
export interface Shop {
  x:number; z:number; w:number; d:number; h:number;
  style:ShopStyle; coat:string; tile:string; trim:string;
}
// Widths and depths are full dimensions. Both shop rows face the plaza.
export const SHOPS:Shop[] = [
  {x:-36,z:-21,w:11,d:11,h:10.1,style:'tower',coat:'#ffe5bc',tile:'#235475',trim:'#bf4241'},
  {x:-23,z:-21,w:11,d:10,h:7.7,style:'twin',coat:'#b7e0d7',tile:'#316688',trim:'#167577'},
  {x:-10.5,z:-20,w:9,d:11,h:9,style:'arcade',coat:'#f3ccb3',tile:'#c34240',trim:'#397d76'},
  {x:11.5,z:-21,w:10,d:12,h:11.4,style:'dormer',coat:'#ffe6bc',tile:'#8e4265',trim:'#603952'},
  {x:24,z:-20,w:10,d:11,h:6.6,style:'hip',coat:'#e7e6da',tile:'#157777',trim:'#df7153'},
  {x:36,z:-22,w:10,d:12,h:8.7,style:'gable',coat:'#f8c574',tile:'#b94837',trim:'#863e31'},
  {x:-36,z:20,w:11,d:11,h:8.4,style:'hip',coat:'#f9cf81',tile:'#ac5231',trim:'#97514a'},
  {x:-23,z:21,w:11,d:12,h:11.4,style:'gable',coat:'#eed3c6',tile:'#167777',trim:'#453b64'},
  {x:-10,z:21,w:10,d:10,h:6.6,style:'dormer',coat:'#fff0cd',tile:'#365e99',trim:'#3d6d95'},
  {x:23,z:20,w:11,d:11,h:9.2,style:'arcade',coat:'#bedce4',tile:'#8f4662',trim:'#315780'},
  {x:36,z:22,w:10,d:12,h:10.2,style:'twin',coat:'#ffeacc',tile:'#1c7579',trim:'#c75043'},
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
export const LINDENS = [[-43,-11],[-43,11],[-17,32],[-22,-32],[11,-32],[28,32],
  [44,29],[43,-30],[14,21],[-9,10],[-42,32]] as const;

const citizen = (name:string, x:number, z:number, yaw:number, line:string) =>
  ({name, x:MARKET.x+x, z:MARKET.z+z, yaw, line});
export const MARKET_PEOPLE = [
  citizen('栀子 · 花铺',34,-9.6,0,'欢迎来铃帆集！钟楼下的花，都是从晚霞台地带来的。'),
  citizen('青岚 · 调香师',25,-9.6,0,'白瓶里装着松针和橙花。下雨的时候，香味会更浓。'),
  citizen('阿梨 · 果商',16,-9.6,0,'黄的是日穗高原的梨，红的是山口的苹果。挑个最甜的吧！'),
  citizen('云绡 · 织工',7,-9.6,0,'看看头顶这些小帆旗，家家都绣了自己的花纹。'),
  citizen('春棠 · 园丁',-7,-9.6,0,'沿着钟楼前的路往南走，能看到喷泉和茶亭。'),
  citizen('麦奇 · 面包师',-16,-9.6,0,'刚出炉的蜂蜜面包，趁热掰开才香。'),
  citizen('江叔 · 陶匠',-34,-9.6,0,'这批青釉杯用了河床里的细泥，每一只开片都不同。'),
  citizen('蓝靛 · 染匠',-34,9.6,Math.PI,'蓝布上那一圈圈白纹，照着月贝湾的浪画的。'),
  citizen('杜衡 · 药师',-25,9.6,Math.PI,'走远路前先歇歇脚。西北边山路长，雪线以上记得添件衣裳。'),
  citizen('桃生 · 农夫',-16,9.6,Math.PI,'从农场到这儿要翻两道坡，趁着晨雾出发刚刚好。'),
  citizen('余陶 · 学徒',16,9.6,Math.PI,'师父的店在街那头，我做的第一批花瓶今天也摆上了！'),
  citizen('酥酥 · 糕点师',25,9.6,Math.PI,'沿街闻到的肉桂香就是从这里飘出去的。'),
  citizen('织秋 · 裁缝',34,9.6,Math.PI,'新到的布料都在这排花棚下，紫色那卷留给了王城的客人。'),
  citizen('朝露 · 信使',39,-3.9,-1.15,'穿过东门沿着石路下山，就能回铃风原野。'),
  citizen('澄音 · 钟表匠',2.8,-14.5,-.47,'听，钟楼里的齿轮还在走。每到集日，我都上去校准一次。'),
  citizen('竹溪 · 茶娘',2,20.2,Math.PI,'茶亭四面通风，坐在这里就能看见整条集市。'),
  citizen('谷雨 · 旅人',-4.3,6.4,1.26,'我一路从东边的云冠王城来，这里总算能歇脚了。'),
  citizen('灯舟 · 货郎',-24.2,-4.4,Math.PI,'风从海上来，听见檐下的铃铛响了吗？'),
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
  if(style!=='arcade')volume(x,z+face*d*.5,w*.62+.32,2.91,4.7,3.35);
}
for(const {x,z,stock} of STALLS){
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
volume(0,-24,8.58,8.91,32);
volume(0,-24,6.43,9.43,5.67,4.17);
volume(0,-24,10.4,10.4,32,9.86);
volume(0,-24,11.2,11.2,32,22.38);
volume(-32,32,6.5,6.5,17.1);
volume(-32,28.68,12,1.68,17.5,4);
volume(0,9.7,5.34,5.34,4.1);
for(const z of [-6.1,6.1])volume(43,z,2.22,2.22,11.6);
volume(43,0,4.8,16.18,13.78,6.3);
export const FESTOONS = [-38.5,-20.5,-3,11.5,29.5] as const;
for(const x of FESTOONS) {
  for(const z of [-6.3,6.3]) volume(x,z,.49,.49,7.97);
  volume(x,0,.88,12.6,8,5.44);
}

// Most movement probes are nowhere near a town. Inside, a small fixed grid
// limits narrow-phase roof and wall tests to the current section of street.
const cells:Volume[][]=Array.from({length:14*12},()=>[]);
const col=(x:number)=>Math.max(0,Math.min(13,Math.floor((x+56)/8)));
const row=(z:number)=>Math.max(0,Math.min(11,Math.floor((z+48)/8)));
for(const box of solids){
  for(let i=col(box.x-box.w);i<=col(box.x+box.w);i++)
    for(let j=row(box.z-box.d);j<=row(box.z+box.d);j++)cells[i+j*14].push(box);
}
function clearance(x:number,z:number,margin:number,flight:boolean,y?:number){
  x-=MARKET.x; z-=MARKET.z;
  if(Math.abs(x)>MARKET.halfX+margin || Math.abs(z)>MARKET.halfZ+margin)return -Infinity;
  let peak=-Infinity;
  for(let i=col(x-margin);i<=col(x+margin);i++)for(let j=row(z-margin);j<=row(z+margin);j++){
    for(const a of cells[i+j*14]){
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
  if(Math.abs(x-MARKET.x)<=MARKET.halfX && Math.abs(z-MARKET.z)<=MARKET.halfZ)return MARKET.y;
}

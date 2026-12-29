import { SECRET_SITES, type SecretKind } from '../graph/secretSites';
import { FRONTIER_SITES, SETTLEMENTS } from '../graph/outerRanges';
import { EXPEDITION_PLACES } from '../graph/expeditionLayout';
import { PLATFORMS, windDeck } from '../graph/windReach';
import { ADVENTURE_CAMPS, HARBOR_MEADOW } from './adventureLocations';
import { TRAIL_MARKS } from './explorationTrails';
import { TRAIL_STOPS, type TrailRegion } from './trailStops';
import { marketFloor } from './marketLayout';
import { highCastleFloor } from './highCastleLayout';
import { strongholdFloor } from './strongholdSites';
import { ECHO_TREE_GROVES } from './heroSites';
import { SKY_PASSAGES } from './skyPassages';
import { expandedSpeciesById } from '../rpg/petStats';
import type { WildObservation } from './RoamingPets';
import type { Object3D } from 'three';

type Place = { readonly x:number; readonly z:number };
type Kind = 'rest'|'lookout'|'inscription';
export interface TrailVisit extends Place {
  readonly id:string;
  readonly kind:Kind|'tracks';
  readonly name:string;
  readonly action:string;
  readonly text:string;
  readonly reach:number;
  readonly nextId?:string;
}

const area:Record<TrailRegion,string> = {
  harbor:'港湾', falls:'镜泉', orchard:'杏花道', dunes:'赤砂道',
  whale:'雪脊', shore:'南岸', crown:'云路',
};
const exhibits:Record<TrailRegion,string> = {
  harbor:'双帆船模', falls:'三层水渠', orchard:'八辐水轮', dunes:'石扇日晷',
  whale:'云鲸雕像', shore:'含珠扇贝', crown:'铜筒望远镜',
};
const reliefs:Record<TrailRegion,string> = {
  harbor:'双帆', falls:'飞瀑', orchard:'花枝', dunes:'山日',
  whale:'鲸尾', shore:'海珠', crown:'王冠',
};
const activities:Record<SecretKind,string> = {
  prism:'转动棱镜', beacon:'回应灯号', trail:'循迹寻宝',
  garden:'引蝶开花', chime:'拨响风铃', pond:'引鱼跃水',
};
const bearings=['东','东南','南','西南','西','西北','北','东北'];
const games=SECRET_SITES.filter(s=>s.y===undefined);
function bearing(dx:number,dz:number) {
  return bearings[(8+Math.round(Math.atan2(dz,dx)*4/Math.PI))%8];
}

// Trail directions are bearings to real, repeatable encounters on the map.
// They are not walking distances or promises of a clear straight-line path.
function signpost(point:Place) {
  let next=games[0], nearest=Infinity;
  for (const game of games) {
    const d=(game.x-point.x)**2+(game.z-point.z)**2;
    if (d<nearest) { nearest=d; next=game; }
  }
  const dir=bearing(next.x-point.x,next.z-point.z);
  return { nextId:next.id, clue:dir+'边约'+Math.round(Math.sqrt(nearest))+'米，去「'+next.name+'」'+activities[next.kind]+'。' };
}

function buildVisits():readonly TrailVisit[] {
  const visits:TrailVisit[]=[];
  function add(p:Place,id:string,name:string,kind:Kind,action:string,opening:string,reach=6.9) {
    const {nextId,clue}=signpost(p);
    visits.push({x:p.x,z:p.z,id,kind,name,action,reach,nextId,text:opening+clue});
  }
  const upgrades=new Set(TRAIL_STOPS.map(s=>s.replaces));
  // Match the actual display chosen by waysideWonders.detail. Replacements
  // use the carved scene itself, never the lamp hidden under its pedestal.
  TRAIL_MARKS.forEach((p,i)=>{
    if(upgrades.has(i))return;
    const city=marketFloor(p.x,p.z)!==undefined || highCastleFloor(p.x,p.z)!==undefined;
    const style=i===0 ? 0 : city ? (i%2===0 ? 3 : 0) : i%6;
    const id='mark-'+i, name=area[p.region];
    switch(style) {
      case 0: add(p,id,name+'路灯','lookout','辨向','认准灯下的三角旗。');break;
      case 1: add(p,id,name+'星环碑','inscription','读碑','星环下的碑记指向一处奇遇。');break;
      case 2:
        if(p.region==='dunes')add(p,id,name+'琥珀苇','lookout','观景','一丛苇尖染上了琥珀色。');
        else if(p.region==='whale')
          add(p,id,name+'晶簇','lookout','观景','晶尖一明一暗，像一串路标。');
        else add(p,id,name+'铃花','lookout','赏花','花心藏着一点亮光。');
        break;
      case 3: add(p,id,name+'长椅','rest','歇脚','在木椅旁松松肩。');break;
      case 4: add(p,id,name+'拱窗','lookout','观景','退半步，把远景收进拱窗。');break;
      case 5: add(p,id,name+'风标','lookout','辨向','风标舒开两翼，正对着驿路。');break;
    }
  });
  for (const p of TRAIL_STOPS) {
    const name=area[p.region];
    switch(p.kind) {
      case 'rest': add(p,p.id,name+'歇脚亭','rest','歇脚','在亭檐下缓一缓脚步。');break;
      case 'frame': add(p,p.id,name+'景窗','lookout','观景','从窗边看，山路也成了画。');break;
      case 'shrine': {
        const relief=reliefs[p.region];
        add(p,p.id,name+relief+'碑','inscription','读碑','顺着石上的金线，读出'+relief+'纹。');break;
      }
      case 'exhibit': {
        const prop=exhibits[p.region];
        add(p,p.id,prop,'lookout','看展','绕到展台侧面，细看'+prop+'。');break;
      }
    }
  }
  for (const p of FRONTIER_SITES) add(p,'view-'+p.id,p.name,'lookout','观景','在'+p.name+'停步远望。',8);
  for (const p of EXPEDITION_PLACES) add(p,p.id,p.name,'lookout','观景','从'+p.name+'回望来路。',8);
  for(const town of SETTLEMENTS) {
    const p=town.landing;
    add(p,'arrival-'+town.id,p.name,'lookout','辨向',town.id==='cloud-crown'?
      '沿中轴北行，左边是花苑，右边是练武场。':'长街一路向西，钟楼给进城人指路。',7);
  }
  add({x:225.5,z:24},'falls-turn','银叶林岔道','lookout','辨向','向西南可回营地，北边是星汐天文塔。');
  // The passes are open terrain. Survey the slope itself and give a bearing
  // without inventing a signpost, a creature sighting, or a straight path.
  for (const [x,z,name,opening] of passes)
    add({x,z},'pass-'+x+'-'+z,name,'lookout','辨向',opening,8);
  for (const [id,p] of Object.entries(ADVENTURE_CAMPS))
    add(p,'camp-'+id,'野外营地','rest','歇脚','在营地收拾好行囊。',8);
  add(HARBOR_MEADOW,'meadow','朝岚花坡','lookout','赏花','花坡上能听见海风。',7);
  ECHO_TREE_GROVES.forEach(([x,z],i)=>add({x,z},'tree-'+i,'回声树','rest','歇脚','在树荫下听一会儿风声。',8));
  SKY_PASSAGES.forEach(p=>add(p,'wind-'+p.id,'上升气流','lookout','辨向','飞行时顺着气流穿过金环。',8));
  for (const key of ['pass','bend','south','center'] as const) {
    const titles={pass:'风桥山口',bend:'转风台',south:'云帆驿南台',center:'云帆驿中庭'};
    const p=PLATFORMS[key],west=key==='center';
    visits.push({...p,id:'deck-'+key,name:titles[key],kind:'lookout',action:'辨向',reach:6,
      nextId:'wind-west', text:west ? '往西穿过风桥，可在听风塔收拢晨风。' :
        '沿金边风桥到云帆驿中庭，再向西去听风塔收拢晨风。'});
  }
  return visits;
}

// The two eastern approaches run abreast here. Each shared position is
// measured on both meshes, including the rise on the way to the ice arch.
const passes:readonly [number,number,string,string][]=[
  [497,-171,'环谷西南坡','冰川环谷在东北，王城在东南。'],
  [523,-224,'西坡缓台','缓坡北面是低鞍，回王城可往东南找花苑。'],
  [549,-277,'谷西低鞍','冰川环谷在东。往东北，坡度会越来越大。'],
  [572,-323,'环谷西脊','往东南可转入环谷，东北坡还要再爬一段。'],
  [591,-360,'北脊高处','前后两坡在脚下分开，环谷留在东南。'],
  [615,-407,'北坡回折','回望东南方的环谷，再沿缓坡向北。'],
  [640,-458,'冰羽南麓','向东北越过长坡，便是冰羽拱门。'],
  [656,-490,'雪脊斜坡','脚下长坡升向东北，折回西南就是下坡。'],
  [676,-531,'冰羽门前坡','拱门在东北，找棱镜可以先绕到门的西南侧。'],
  [694,-568,'冰羽西肩','拱门在东边，找流彩要向东南下坡。'],
  [703,-587,'冰羽北坡','冰尖立在东北方，拱门在东南的坡下。'],
  [231,-149,'云帆南坡','云帆驿在西北，向南则是镜湖一带。'],
  [282,-175,'云帆东麓','回云帆驿要往西，北风草甸还在北边。'],
  [337,-202,'草甸东坡','登上缓坡，向西北辨认草甸的方向。'],
  [393,-231,'草甸远岫','南边是星落营地，往东北山路渐高。'],
  [450,-259,'两谷分水岭','西北是北风草甸，东边是冰川环谷。'],
  [495,-282,'环谷西台','顺坡向东走，地势先降后升。'],
  [546,-307,'谷口低地','要去冰川环谷，认准东面的上坡。'],
  [588,-328,'谷口高地','冰川环谷在东南，越过西坡便是低地。'],
  [266,-171,'云帆东岔','往西北找云帆驿，向南可回镜湖。'],
  [294,-226,'北风前坡','草甸在西北，折向西边能到云帆驿。'],
  [321,-281,'草甸南肩','向西北去草甸，想找雪地花芽就走它的东南侧。'],
  [349,-336,'草甸东望','北风草甸就在西面，沿坡向北，山势又要抬头了。'],
  [376,-391,'北坡小脊','回望西南的草甸，山脊两侧都是下坡。'],
  [401,-440,'北坡谷底','西南通向北风草甸，云鲸峡则在西北。'],
];

export const TRAIL_VISITS=buildVisits();

// Index every cell touched by a small activation disc once. The interaction
// loop then checks only local entries, without rebuilding candidate arrays.
const cell=(n:number)=>Math.floor(n/16);
const grid=new Map<number,TrailVisit[]>();
for(const v of TRAIL_VISITS) {
  for(let i=cell(v.x-v.reach);i<=cell(v.x+v.reach);i++)
    for(let j=cell(v.z-v.reach);j<=cell(v.z+v.reach);j++) {
      const key=i+j*1024, list=grid.get(key);
      if(list)list.push(v);
      else grid.set(key,[v]);
    }
}

// The HUD already projects the animal and rejects hidden or occluded
// individuals. Match that exact observation and spawn, never species alone.
const tracks=new WeakMap<WildObservation,{mesh:Object3D;from:{x:number;z:number};visit:TrailVisit}>();
function trace(feet:Place,focus:WildObservation,children:readonly Object3D[]) {
  const {spot,individual}=focus;
  for(const m of children) {
    if(!m.visible || m.name!==spot.id || m.userData.speciesId!==individual.speciesId)continue;
    const previous=tracks.get(focus);
    if(previous?.mesh===m) {
      previous.from.x=feet.x;
      previous.from.z=feet.z;
      return previous.visit;
    }
    const name=expandedSpeciesById(individual.speciesId)?.name;
    if(!name)return;
    const p=m.position,from={x:feet.x,z:feet.z};
    const visit:TrailVisit={id:'track-'+spot.id+'-'+individual.seed,kind:'tracks',action:'寻踪',name,reach:14,
      get x(){return p.x;},get z(){return p.z;},
      get text(){
        const dx=p.x-from.x,dz=p.z-from.z;
        return name+'在'+bearing(dx,dz)+'边约'+Math.round(Math.hypot(dx,dz))+'米处。放慢脚步，靠近后再试着结识它。';
      }};
    tracks.set(focus,{mesh:m,from,visit});
    return visit;
  }
}

// A stationary traveller keeps the same object between ticks. Only check
// surface heights inside a local interaction disc, including raised decks.
export function nearbyTrailVisit(feet:Place & {readonly y:number},floor:(x:number,z:number)=>number,
    focus?:WildObservation,children?:readonly Object3D[]):TrailVisit|undefined {
  let nearest:TrailVisit|undefined,best=Infinity;
  const list=grid.get(cell(feet.x)+cell(feet.z)*1024);
  if(list)for (const p of list) {
    const dx=feet.x-p.x;
    if (Math.abs(dx)>p.reach)continue;
    const dz=feet.z-p.z, d=dx*dx+dz*dz;
    if (d>p.reach*p.reach || d>=best)continue;
    const y=windDeck(p.x,p.z)??highCastleFloor(p.x,p.z)??marketFloor(p.x,p.z)??strongholdFloor(p.x,p.z)??floor(p.x,p.z);
    if (!(Math.abs(feet.y-y)<=2.6))continue;
    nearest=p;best=d;
  }
  return nearest ?? (focus && children ? trace(feet,focus,children) : undefined);
}

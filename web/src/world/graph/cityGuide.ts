import { merchants, courtiers, type Citizen } from '../render/citizens';
import { ALL_SEALS, type Commission, type RunId } from '../rpg/townLife';
import type { VoyageMark } from '../ui/VoyageIcon';

export type CityKey = 'bell-market' | 'cloud-crown';
export type Service = 'shop'|'team'|'nest'|'dex'|'quests'|'skills'|'training'|'evolution'|'park'|'trainers'|'gym'|'badge'|'interact';
export const SERVICE_NAME: Record<Service,string>={
  shop:'道具商店',team:'出战编队',nest:'孵化暖巢',dex:'精灵图鉴',quests:'冒险委托',skills:'学习配招',
  training:'伙伴特训',evolution:'形态进化',park:'宠物公园',trainers:'挑战训练师',gym:'挑战道馆',badge:'查看徽章',interact:'陪伴伙伴',
};
export interface CityStop {
  id:string;
  street:CityKey;
  sectorId:'sector-start'|'sector-deep';
  x:number; z:number; yaw:number;
  name:string;
  hint:string;
  npc:Citizen;
  job:Commission;
  title:string;
  action:string;
  service:Service;
  mark:VoyageMark;
}

// Each stop is a place to stand on the approach side. Moving a resident
// also moves the interaction, the atlas marker and its street directions.
function stop(job:Commission,street:CityKey,who:string,name:string,title:string,action:string,
  hint:string,service:Service,mark:VoyageMark,reach=2.85):CityStop {
  const town=street==='bell-market';
  const npc=(town?merchants:courtiers).find(p=>p.name.startsWith(who+' · '));
  if (!npc)throw Error('Missing host for '+job);
  return {id:'city-'+job, job, street,sectorId:town?'sector-start':'sector-deep',name,title,action,hint,service,mark,npc,
    x:npc.x+reach*Math.sin(npc.yaw),z:npc.z+reach*Math.cos(npc.yaw),yaw:npc.yaw-Math.PI};
}

export const CITY_STOPS:Record<Commission,CityStop>={
  courier:stop('courier','bell-market','禾铃','风铃驿站','长街急件','接下邮袋',
    '穿过老街的金环，送信到西市。可以骑乘，沿途还能为精灵蛋积攒步数。','team','letter',2.5),
  orchard:stop('orchard','bell-market','青禾','蜜梨果园','收获时分','提起果篮',
    '接住六颗熟梨，躲开松果。把收获带去烘焙巷，做给孵育师和王城花师。','park','cottage',3),
  oven:stop('oven','bell-market','松露','烘焙巷','蜂蜜梨酥','开始烘焙',
    '带来两颗蜜梨，按火候揉面、刷蜜、烘烤。做好的三份梨酥可以分送给精灵。','shop','workshop',3),
  nursery:stop('nursery','bell-market','茉芽','琉芽温室','暖巢的点心','送一份梨酥',
    '给刚破壳的幼崽送一份梨酥。还没有蛋的话，可以在这里领取第一枚。','nest','companion',2.6),
  loom:stop('loom','bell-market','织汐','溪桥染坊','一渠青蓝','接通染渠',
    '转动木槽，把蓝染从左边的水车引到右边的染缸。带一条彩缎给王城驿使。','evolution','rain',3),
  guild:stop('guild','bell-market','格里','远帆商会','野外寻踪','提交观察手记',
    '在群岛上主动接近两种不同的野生精灵。商会需要的是野外观察记录，无需收服。','dex','explore',2.5),
  outpost:stop('outpost','cloud-crown','云筝','南门驿站','两城来信','递交信和彩缎',
    '先在铃帆集送过邮袋，再带一条染坊的彩缎来，给王城的新旗镶边。','quests','sail',3),
  garden:stop('garden','cloud-crown','苔音','琉璃花苑','花下茶会','请伙伴吃梨酥',
    '把一份梨酥带到花苑，展示一条已收服的精灵图鉴记录。花师不会收走你的伙伴。','interact','clear',3),
  academy:stop('academy','cloud-crown','墨羽','潮汐书院','星图课','点亮星图',
    '按星光划过的顺序点亮星座。连过三轮，修复航海手记的最后一页。','skills','moon',3),
  falcon:stop('falcon','cloud-crown','岚翎','飞羽台','王城巡游','开始巡游',
    '沿蓝色路标穿过北街和内城侧门，越过八道金环到达东边的练武场。','training','flight',3),
  arena:stop('arena','cloud-crown','曜武','曦光练武场','第一场胜利','验证战绩',
    '在训练师挑战里赢下一场对决，向教官领取徽记。以前取得的胜利也算数。','trainers','duel',3),
  sanctum:stop('sanctum','cloud-crown','晖璃','星辉圣堂','星羽授勋','点亮星羽环',
    '集齐另外十一枚印章，唤醒星羽环。它会随着你的脚步在双城留下金色星光。','badge','trophy',3),
};
export const CITY_VISITS=ALL_SEALS.map(id=>CITY_STOPS[id]);
export const hostsByPerson=new Map(CITY_VISITS.map(stop=>[stop.npc,stop]));

export const COURSES:Record<RunId,readonly (readonly [number,number])[]> = {
  courier:[[-230,124],[-246,124],[-270,124],[-297,124],[-330,124],[-355,124],[-372,124],[-372,112]],
  falcon:[[661,-163],[683,-163],[683,-133],[683,-96],[683,-77],[714,-77],[780,-77],[844,-77]],
};
export const COURSE_SECONDS:Record<RunId,number>={courier:65,falcon:100};
export function serviceFor(person:Citizen):Service|undefined {
  const job=person.name.split(' · ')[1];
  if(/药师|果商|花铺|陶匠|面包师|酿造师|验货员|货郎|颜料商|杂货|药草师|旅店/.test(job))return 'shop';
  if(/星官|史官|制图员|修书匠|学者/.test(job))return 'dex';
  if(/卫士|骑士|守门人|卫兵/.test(job))return 'gym';
  if(/牧者|园丁|花匠|育雏员/.test(job))return 'park';
  if(/织娘|裁缝|染匠|织工|调香师/.test(job))return 'evolution';
  if(/守巢人|花房学徒/.test(job))return 'nest';
  if(/车夫|信使|领航员|旅人/.test(job))return 'quests';
  return undefined;
}

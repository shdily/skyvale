// Each seal persists only its highest dial position. Keep the order and side
// of the three switches stable so that partial expeditions can resume.
export const HALL_KEYS = ['quay','summit','orrery','tempest'] as const;
export type HallKey = (typeof HALL_KEYS)[number];
export type HallProgress = Partial<Record<HallKey,number>>;
export type SwitchSide = 0 | 1;
export interface Mechanism {
  name:string;
  seal:string;
  stages: readonly {task:string; options:readonly [string,string]; side:SwitchSide; clue:string; result:string}[];
}
export const HALL_REWARD = 18;
export const MECHANISMS: Record<HallKey,Mechanism> = {
  quay: {
    name:'调度罗盘',seal:'潮汐航印',
    stages:[
      {task:'启航钟响了。引航员举起青旗，青帆正等你开闸。',
       options:['放行青帆','放行金帆'],side:0,clue:'先让引航船穿过浅滩。',result:'青帆在浅滩外点起了引航灯。'},
      {task:'海雾压低，船头只能看见右舷的一点灯火。',
       options:['转向左舷','转向右舷'],side:1,clue:'追着引航灯走，避开暗礁。',result:'船队绕过了左舷的礁石。'},
      {task:'帆索绷紧，潮水正在回落。趁风还在，把船队送出港湾。',
       options:['抛锚','升满帆'],side:1,clue:'别让退潮把船留在沙洲上。',result:'最后一面帆越过了防波堤。'},
    ],
  },
  summit: {
    name:'双曦分光镜',seal:'双曦棱印',
    stages:[
      {task:'第一缕晨光落在东壁。转动铜镜，接住这道光。',
       options:['镜面朝东','镜面朝西'],side:0,clue:'朝向日出的山口。',result:'一道金线沿着镜缘亮起。'},
      {task:'镜背浮现一片海蓝色的羽纹。让同色的棱镜承接晨光。',
       options:['琥珀棱镜','蓝晶棱镜'],side:1,clue:'蓝晶与海水的颜色相同。',result:'蓝晶投下了半只羽翼。'},
      {task:'另一片羽翼还藏在影子里。把两道光合成一只展翅的鸟。',
       options:['合拢镜翼','分开镜翼'],side:0,clue:'让两片翅膀在镜心相接。',result:'羽影穿过镜心，飞向云海。'},
    ],
  },
  orrery: {
    name:'月轨星仪',seal:'月轨星印',
    stages:[
      {task:'月轮从云底探出一角，外环刻着与它相同的银弧。',
       options:['推动内环','推动外环'],side:1,clue:'银弧刻在最外侧。',result:'银弧接住了月光。'},
      {task:'星图缺了一角，北方的星芒正在闪动。将指针移到缺口。',
       options:['指向北方','指向南方'],side:0,clue:'北边的星芒闪得最亮。',result:'北星回到了月轨上。'},
      {task:'内外两环已经重合。趁星影还在一起，固定星轨。',
       options:['扣下星锁','松开星锁'],side:0,clue:'星锁能让两环停在此刻。',result:'星锁扣合，穹顶映出了整条银河。'},
    ],
  },
  tempest: {
    name:'雷芯引流阵',seal:'鸣雷晶印',
    stages:[
      {task:'乌云压城，雷光在塔尖游走。把引雷针升到屋脊上方。',
       options:['放低引雷针','升起引雷针'],side:1,clue:'引雷针要高过屋脊。',result:'第一束雷光落上了针尖。'},
      {task:'引流槽亮起一道金纹。接通同色的铜链，让雷光流向晶柱。',
       options:['扣上金链','扣上银链'],side:0,clue:'金链上也有一道金纹。',result:'雷光沿着铜链流入晶柱。'},
      {task:'晶柱已经蓄满，余电正沿石缝蔓延。引它沉入大地。',
       options:['接回塔尖','接上地桩'],side:1,clue:'地桩埋在岩层深处。',result:'石缝暗了下来，晶柱仍在发光。'},
    ],
  },
};

export function readHallProgress(value:unknown):HallProgress {
  if(!value||typeof value!=='object')return {};
  const marks:HallProgress={};
  for(const key of HALL_KEYS){
    const n=(value as HallProgress)[key];
    if(typeof n==='number'&&Number.isInteger(n)&&n>0&&n<=MECHANISMS[key].stages.length)marks[key]=n;
  }
  return marks;
}

export function moveDial(key:HallKey,stage:number,side:SwitchSide,marks:HallProgress){
  const steps=MECHANISMS[key].stages;
  const count=marks[key]??0;
  if(!Number.isInteger(stage)||stage<0||stage>=steps.length||stage>count||steps[stage].side!==side)
    return null;
  const next=stage+1;
  const first=next===steps.length && count<next;
  return {stage:next,progress:Math.max(count,next),first,cleared:next===steps.length};
}

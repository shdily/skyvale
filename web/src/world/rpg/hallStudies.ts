// A room is a self-contained practical. Persist only the number of verified
// stages: revisiting a hall never resets a chapter or consumes a companion.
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
      {task:'先到先装。青、白、金、红四船依次进港，先放行一对。',
       options:['青与白','金与红'],side:0,clue:'先进入队列的船先离港。',result:'青白两船出港，余下金、红。'},
      {task:'金、红两船还在等。蓝船刚到，把它编入队列。',
       options:['排在金前','接在红后'],side:1,clue:'新船从队尾加入。',result:'现在依次是金、红、蓝。'},
      {task:'每批最多两船，末批可少装。送走金、红、蓝。',
       options:['开一批','开两批'],side:1,clue:'两船先走，蓝船仍需一次放行。',result:'金红同批，蓝船单独出港。'},
    ],
  },
  summit: {
    name:'双曦分光镜',seal:'双曦棱印',
    stages:[
      {task:'琥珀厅训练，蓝晶厅留作验证。同一张照片的翻转副本放哪边？',
       options:['与原图同组','与原图分开'],side:0,clue:'两份几乎相同的照片会泄露验证信息。',result:'同源样本一起分组，避免数据泄漏。'},
      {task:'两厅的照片都要标准化。用哪一组计算均值？',
       options:['合并两厅','只用训练组'],side:1,clue:'验证数据不参与拟合。',result:'用训练均值处理两组。'},
      {task:'琥珀厅负责更新模型。哪一组只用来比较候选模型？',
       options:['验证组','训练组'],side:0,clue:'用没参与本轮训练的数据评估泛化。',result:'选定模型后，再用独立测试组评估。'},
    ],
  },
  orrery: {
    name:'星轨配准仪',seal:'月轨星印',
    stages:[
      {task:'两颗星落在数轴 2 和 8 上，把它们的均值标在环上。',
       options:['刻度 6','刻度 5'],side:1,clue:'两颗星的位置相加，再除以 2。',result:'星环中心落在刻度 5。'},
      {task:'将 5 移到原点。原来位于 2 的星现在在哪？',
       options:['−3','＋3'],side:0,clue:'每个坐标都减去同一个均值。',result:'两颗星的新坐标是 −3 和 ＋3。'},
      {task:'两颗星的坐标都除以 3，再读出它们的间距。',
       options:['2 格','6 格'],side:0,clue:'从 −1 到 ＋1 跨过两个单位。',result:'等比例缩放改变了距离，次序没变。'},
    ],
  },
  tempest: {
    name:'雷芯稳压阵',seal:'鸣雷晶印',
    stages:[
      {task:'调节能量 w，让 (w−3)² 最小。现在 w 是 5。',
       options:['升高','降低'],side:1,clue:'让能量靠近 3，误差就会变小。',result:'在 5 处梯度为 4，沿反方向调整。'},
      {task:'w 为 5，梯度为 4，学习率为 0.5。做一步梯度下降。',
       options:['调至 3','调至 7'],side:0,clue:'从 5 减去 0.5 × 4。',result:'误差降到了 0。'},
      {task:'此时 w 为 3，梯度为 0。再按相同规则调一次。',
       options:['调至 1','保持 3'],side:1,clue:'学习率乘以零，改变量也为零。',result:'雷芯稳定在这个二次函数的最低点。'},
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

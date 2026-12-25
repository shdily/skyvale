import { playtest } from '../../app/playtest';
import { KNOWLEDGE_REQUIREMENTS, missingKnowledge, type KnowledgeProgress } from '@/world/learning/knowledge';
import { WORLD_ISLANDS, type WorldIslandDef } from '@/world/graph/worldContent';
import { ADVENTURE_GATES } from '@/world/render/adventureLocations';
import type { SanctuaryId } from '@/world/rpg/sanctuaries';

/**
 * 遗迹掌握记录决定灯灵成长、学习顺序和两座渡门的开放状态。
 */

export type CompanionStage = 0 | 1 | 2 | 3;

export interface CompanionEvolution {
  stage: CompanionStage;
  codename: string;
  title: string;
  accent: string;
  summary: string;
  progressRatio: number;
}

export interface ActNarrative {
  actNumber: 1 | 2 | 3;
  name: string;
  subtitle: string;
  storyBeat: string;
  sectorId: string;
  doneCount: number;
  totalCount: number;
}

export interface LearningFlowSnapshot {
  companion: CompanionEvolution;
  currentAct: ActNarrative;
  prevStation: WorldIslandDef | null;
  nextStation: WorldIslandDef | null;
  afterNextStation: WorldIslandDef | null;
  /** Concise pedagogical bridge explaining WHY `nextStation` follows `prevStation`. */
  bridgeReason: string;
  /** Whether each Sector Star-Gate (I->II and II->III) has been unlocked by progress. */
  gate1Unlocked: boolean;
  gate2Unlocked: boolean;
  /** Whether the linked Sanctuary trial for Gate 1 / Gate 2 is satisfied (or bypassed by legacy save progress). */
  gate1SanctuaryCleared: boolean;
  gate2SanctuaryCleared: boolean;
}

/** Explicit pedagogical "Why Next?" transitions linking every chapter in the 21-station flow. */
const FLOW_BRIDGES: Record<string, string> = {
  '1.1': '点亮晨环回响台，跟着信号看模型如何根据误差更新。',
  '1.2': '打通训练闭环后，用可微损失地形为灯灵装上「误差指南针」。',
  '1.3': '沿负梯度下坡，下一步决定每步迈多大：调准学习率防发散。',
  '1.4': '会下坡后必须守住考试公平：三区隔离防止测试集泄密。',
  '1.5': '守住考场后直面核心难题：识别「死背训练噪声」的过拟合陷阱。',
  '2.1': '第一幕完成！跨过渡门进入架构圣殿，激活多层神经元链式反传。',
  '2.2': '有了通用网络，下一步为灯灵锻造「光学视觉」：CNN 权重共享。',
  '2.3': '学会看图后唤醒「上下文语言」：Transformer 注意力跨词直连。',
  '2.4': '将视觉感知推向实战：同时算出「物体在哪」与「它是谁」。',
  '2.5': '加入时间维度：沿因果时间窗预测未来，严防未来信息穿越。',
  '2.6': '并非万物皆深度网络：掌握表格数据王者——晶体决策树分裂。',
  '2.7': '收官银叶林海：用动量与 AdamW 助推器冲出平坦鞍点高原。',
  '3.1': '第二幕成型！深入精调阵，先学会在保持语义前提下「无中生有」扩增数据。',
  '3.2': '数据扩增后聚焦关键短板：用 Focal Loss 攻坚难例，同时警惕脏标签。',
  '3.3': '训练变强后学会见好就收：在验证谷底锁存最佳检查点。',
  '3.4': '面对小数据集不再从零训练：冻结预训练主干高效迁移知识。',
  '3.5': '进阶大模型微调利器：冰封巨型主干 W，用 <1% LoRA 低秩旁路撬动适配。',
  '3.6': '打破单一感官边界：通过 CLIP 对比对齐，让灯灵融通视觉与语言。',
  '3.7': '学会新技能不能忘旧本领：用 EWC 弹性锚点与回放对抗灾难性遗忘。',
  '3.8': '进入工程排障实战：掌握 8 样本过拟合探针与梯度裁剪急救术。',
  '3.9': '终极加冕：用控制变量消融实验与多种子方差，把直觉沉淀为科学结论。',
};

const ACTS = [
  {
    actNumber: 1 as const,
    name: '第一幕 · 失落的灯',
    subtitle: '赋予灯灵感知与纠错本能',
    storyBeat: '你在铃风的废墟里拾起一盏沉睡的旧灯。打通训练闭环与梯度力学，唤醒它的第一次学习脉冲。',
    sectorId: 'sector-start',
  },
  {
    actNumber: 2 as const,
    name: '第二幕 · 林海织路',
    subtitle: '锻造视觉、语言与自适应大脑',
    storyBeat: '渡门已开启！穿梭银叶林海，依次为灯灵装上神经网络、卷积视觉、注意力语言与 AdamW 加速引擎。',
    sectorId: 'sector-arch',
  },
  {
    actNumber: 3 as const,
    name: '第三幕 · 暮潮余铭',
    subtitle: '低秩进化、跨模态融合与科学落地',
    storyBeat: '决战星落海岸！驾驭 LoRA、CLIP 多模态与 EWC 记忆锚点，让灯灵蜕变为稳定可靠的完全体智能。',
    sectorId: 'sector-deep',
  },
];

export function computeCompanionEvolution(completedCount: number): CompanionEvolution {
  const ratio = Math.min(1, completedCount / WORLD_ISLANDS.length);
  if (completedCount >= 18) {
    return {
      stage: 3,
      codename: 'SPARK-Ω · SOVEREIGN',
      title: '暮潮共鸣',
      accent: '#a78bfa',
      summary: '视觉、语言、低秩微调与科学消融全面贯通。',
      progressRatio: ratio,
    };
  }
  if (completedCount >= 10) {
    return {
      stage: 2,
      codename: 'SPARK-Ω · CORTEX',
      title: '林枝回响',
      accent: '#38e2f0',
      summary: '卷积视觉与注意力语义双核共振，准备探索星落海岸。',
      progressRatio: ratio,
    };
  }
  if (completedCount >= 3) {
    return {
      stage: 1,
      codename: 'SPARK-Ω · GRADIENT',
      title: '铃风回响',
      accent: '#f2a63b',
      summary: '已掌握误差反向传播与收敛节律，向银叶林海进发。',
      progressRatio: ratio,
    };
  }
  return {
    stage: 0,
    codename: 'SPARK-Ω · SEED',
    title: '微光初燃',
    accent: '#7cd4f8',
    summary: '等待第一批训练脉冲唤醒核心权重。',
    progressRatio: ratio,
  };
}

export function nextStationInFlow(chapterId: string): WorldIslandDef | null {
  const idx = WORLD_ISLANDS.findIndex((i) => i.chapterId === chapterId);
  if (idx < 0 || idx + 1 >= WORLD_ISLANDS.length) return null;
  return WORLD_ISLANDS[idx + 1];
}

export function prevStationInFlow(chapterId: string): WorldIslandDef | null {
  const idx = WORLD_ISLANDS.findIndex((i) => i.chapterId === chapterId);
  if (idx <= 0) return null;
  return WORLD_ISLANDS[idx - 1];
}

export interface LearningFlowOptions {
  readonly sanctuaries?: Partial<Record<SanctuaryId, { readonly cleared: boolean }>>;
  readonly discovered?: Record<string, boolean>;
  readonly defeatedEnemies?: Record<string, boolean>;
  readonly knowledge?: KnowledgeProgress;
  readonly legacyLearningPath?: boolean;
}

export function computeLearningFlow(
  completed: Record<string, boolean>,
  options?: LearningFlowOptions,
): LearningFlowSnapshot {
  const completedCount = WORLD_ISLANDS.filter((i) => completed[i.chapterId]).length;
  const companion = computeCompanionEvolution(completedCount);

  const nextIdx = WORLD_ISLANDS.findIndex((i) => !completed[i.chapterId]);
  const nextStation = nextIdx >= 0 ? WORLD_ISLANDS[nextIdx] : null;
  const prevStation = nextIdx > 0 ? WORLD_ISLANDS[nextIdx - 1] : nextIdx === -1 ? WORLD_ISLANDS[WORLD_ISLANDS.length - 1] : null;
  const afterNextStation = nextIdx >= 0
    ? WORLD_ISLANDS.find((station, index) => index > nextIdx && !completed[station.chapterId]) ?? null
    : null;

  const actCounts = ACTS.map((act) => {
    const inAct = WORLD_ISLANDS.filter((i) => i.sectorId === act.sectorId);
    const done = inAct.filter((i) => completed[i.chapterId]).length;
    return { ...act, doneCount: done, totalCount: inAct.length };
  });

  const activeAct =
    (nextStation ? actCounts.find((a) => a.sectorId === nextStation.sectorId) : actCounts[2]) ?? actCounts[0];

  const bridgeReason = nextStation
    ? FLOW_BRIDGES[nextStation.chapterId] ?? nextStation.blurb
    : '全部 21 座知识遗迹已贯通，灯灵已达完全体！可自由重温任意机制或挑战终极 Boss。';

  // Gate-to-Sanctuary linkage with 100% backward compatibility for pre-Sanctuary legacy saves:
  // If an existing save already explored Mirror/Tide chapters or defeated Mirror/Tide foes, keep that gate open!
  const disc = options?.discovered ?? {};
  const defeated = options?.defeatedEnemies ?? {};
  const sanc = options?.sanctuaries;
  const hasMirrorLegacy = actCounts[1].doneCount > 0 || actCounts[2].doneCount > 0
    || Object.keys(disc).some((k) => (k.startsWith('2.') || k.startsWith('3.')) && disc[k])
    || Boolean(defeated['boss-blind-titan'] || defeated['boss-entropy-overlord']);
  const hasTideLegacy = actCounts[2].doneCount > 0
    || Object.keys(disc).some((k) => k.startsWith('3.') && disc[k])
    || Boolean(defeated['boss-entropy-overlord']);

  const gate1SanctuaryCleared = !sanc || Boolean(sanc['dawn-cavern']?.cleared) || hasMirrorLegacy;
  const gate2SanctuaryCleared = !sanc
    || Boolean(sanc['mirror-illusion']?.cleared || sanc['waterfall-grotto']?.cleared)
    || hasTideLegacy;

  const topicMissing = (index: number) => options?.knowledge && !options.legacyLearningPath
    && missingKnowledge(KNOWLEDGE_REQUIREMENTS.gate[index], options.knowledge);

  return {
    companion,
    currentAct: activeAct,
    prevStation,
    nextStation,
    afterNextStation,
    bridgeReason,
    gate1SanctuaryCleared,
    gate2SanctuaryCleared,
    gate1Unlocked: playtest || (actCounts[0].doneCount >= ADVENTURE_GATES[0].required && gate1SanctuaryCleared && !topicMissing(0)),
    gate2Unlocked: playtest || (actCounts[1].doneCount >= ADVENTURE_GATES[1].required && gate2SanctuaryCleared && !topicMissing(1)),
  };
}

/* ================================================= Spark-Ω Live Diegetic Comms */

export type SparkCommsTone = 'story' | 'boss' | 'evolution';

export interface SparkCommsMessage {
  key: string;
  tag: string;
  text: string;
  tone: SparkCommsTone;
}

const SPARK_STATION_WHISPERS: Record<string, string> = {
  '1.1': '灯灵感知到五步心跳：前向推理出预测，反向传播把误差化作权重更新脉冲。',
  '1.2': '损失函数把“猜错多少”刻成平滑山谷——切换斜率 w，看清残差如何把探针推向谷底。',
  '1.3': '在这张二次损失地形上，步幅太大会反复跨过谷底，误差越走越大。',
  '1.4': '对比地点重叠和地点隔离。若反复用测试集挑模型，分数会高估新数据表现。',
  '1.5': '比较无正则和岭回归的验证误差。约束太弱会记住噪声，太强也会丢掉规律。',
  '2.1': '激活深层神经穹顶！留意反传链式衰减如何随着深度让浅层梯度悄然缩水。',
  '2.2': '我的光学视觉正在成型：同一块 3×3 卷积核滑过全图，参数共享带来平移等变。',
  '2.3': '点击外圈词元宝石：观察注意力光束怎样跳过距离限制，把强相关词直接连成语义核。',
  '2.4': '目标检测既要算位置又要判类别；切换 NMS 阈值，看重叠冗余框如何被精准肃清。',
  '2.5': '时间单向流动！切到「随机打乱」看红色未来数据如何穿越因果红线污染预测。',
  '2.6': '表格数据不必盲目堆深度网络：看晶体决策树如何用正交阈值逐层切割特征空间。',
  '2.7': '狭长峡谷里普通 SGD 来回震荡；切到 AdamW，感受动量冲锋与自适应步长的合力。',
  '3.1': '切换到「语义翻转」：数字 6 倒成 9 会直接污染标签——数据增强必须守住语义不变性。',
  '3.2': 'Focal Loss 把激光火力压向困难边界样本，同时要用隔离笼锁死标错的脏标签。',
  '3.3': '训练误差还在降，验证曲线却已掉头向上——早停回滚能帮我们锁住谷底最佳权重。',
  '3.4': '小样本别从零硬训！冰封通用主干、先训分类头再分层微调，既省算力又防崩坏。',
  '3.5': '冻结基座，再训练低秩旁路。参数开销取决于两端维度和秩，线性更新可合并到原权重。',
  '3.6': '视觉立方与文本晶球正朝同一语义超球面对齐，右侧相似度矩阵对角线随之点亮。',
  '3.7': '学新任务不能忘旧本领！切换 EWC 弹性锚点弹簧，看它如何把权重稳在双任务交集。',
  '3.8': '代码不报错但 Loss 纹丝不动？先用 8 样本过拟合探针排障，再用梯度裁剪救火。',
  '3.9': '终极科学加冕：固定种子、控制单一变量、看误差棒方差，让每次迭代都有据可依。',
};

const SPARK_SECTOR_BEATS: Record<string, string> = {
  'sector-start': '进入第一幕·失落的灯：点亮训练闭环、损失地形与学习率三座基石，激活第一座渡门。',
  'sector-arch': '来到银叶林海。在这里为灯灵锻造卷积视觉、注意力语言与 AdamW 引擎。',
  'sector-deep': '踏入第三幕·暮潮余铭！驾驭 LoRA、CLIP 多模态与科学消融，迎战终极长夜领主。',
};

const SPARK_BOSS_INTEL: Record<string, string> = {
  'boss-nan-hydra': '赤焰三首兽把峡谷的步幅放大了。击破护盾后先调稳步幅，再用预热压住开局误差。',
  'boss-blind-titan': '灯灵战术分析：古木巨像只靠笨重全连接硬抗！破盾后以 CNN 权重共享与 GBDT 归纳偏置瓦解铁壁。',
  'boss-entropy-overlord': '灯灵终极警告：长夜领主集合了过拟合与静默 Bug！击穿虚空盾后以单变量消融与 8 样本探针彻底净化。',
};

const SPARK_EVOLUTION_BEATS: Record<CompanionStage, string> = {
  0: '旧灯亮了起来。先去听苔灯讲晨环回响台的来历，再试着点亮它。',
  1: '灯灵进化至二阶「铃风回响」，青铜陀螺环展开。第一渡门由铃风原野的遗迹进度唤醒。',
  2: '⚡ 灯灵进化至三阶「林枝回响」· 视觉与语言双核共振，准备冲刺星落海岸！',
  3: '灯灵晋升终阶「暮潮共鸣」，三棱晶冠全亮。可以继续寻找尚未点亮的遗迹。',
};

export function sparkStationWhisper(chapterId: string): SparkCommsMessage | null {
  const text = SPARK_STATION_WHISPERS[chapterId];
  if (!text) return null;
  return { key: `st-${chapterId}`, tag: `灯灵 · ${chapterId} 神经共鸣`, text, tone: 'story' };
}

export function sparkSectorBeat(sectorId: string): SparkCommsMessage | null {
  const text = SPARK_SECTOR_BEATS[sectorId];
  if (!text) return null;
  return { key: `sec-${sectorId}`, tag: '灯灵 · 群岛旅记', text, tone: 'story' };
}

export function sparkBossIntel(enemyId: string): SparkCommsMessage | null {
  const text = SPARK_BOSS_INTEL[enemyId];
  if (!text) return null;
  return { key: `boss-${enemyId}`, tag: '灯灵 · Boss 弱点破译', text, tone: 'boss' };
}

const SPARK_SANCTUARY_WHISPERS: Record<SanctuaryId, string> = {
  'dawn-cavern': '灯灵感应到北崖深处传来滴水回响——火炬石堆后藏着「萤晶洞窟」，带上协击伙伴去破开晶障吧。',
  'waterfall-grotto': '灯灵在水雾中捕获了焦散流光——镜泉白沫后藏着「飞瀑花庭」，乘风伙伴能带你越过深礁。',
  'mirror-illusion': '林海深处浮现出倒影水镜！「月镜水廊」重力轻缓，记得携带护罩伙伴穿行棘光幕。',
  'tide-echo-ruins': '长夜领主已净化！巨城前庭的「潮汐圣殿」星盘苏醒，三幕训练残响正等待完全体共鸣。',
};

export function sparkSanctuaryWhisper(id: SanctuaryId): SparkCommsMessage {
  return {
    key: `sanc-${id}`,
    tag: '灯灵 · 秘境感应',
    text: SPARK_SANCTUARY_WHISPERS[id],
    tone: 'evolution',
  };
}

export function sparkEvolutionBeat(stage: CompanionStage): SparkCommsMessage {
  return {
    key: `evo-${stage}`,
    tag: stage === 0 ? '灯灵 · 拾回微光' : '灯灵 · 回响相合',
    text: SPARK_EVOLUTION_BEATS[stage],
    tone: stage === 0 ? 'story' : 'evolution',
  };
}

import { readSaveRecord, writeSaveRecord } from '@/app/appSave';
import { companionById } from './modelCompanions';
import { clampBond, writeSharedBond } from './bondSystem';

/**
 * 苍岚之境 · 灵契委托系统（PetQuest）—— 宠物专属任务链 + 宠物日记。
 *
 * 任务链按顺序解锁：完成第 i 个任务才能接取第 i+1 个。
 * 进度由其他系统上报（reportQuestProgress）：触摸/礼物/特训/喂养/玩耍/对战。
 * 领取奖励发放回响碎片、亲密度（写入 petPark 状态并同步成就刻度）与食物。
 *
 * 宠物日记自动记录任务完成与重要时刻（addDiary 供其他系统调用）。
 * 持久化挂在存档 'game' 记录的 petQuest 字段。
 */

/** 任务进度计量口径：与其他系统的上报接口对齐。 */
export type QuestMetric = 'touch' | 'gift' | 'train' | 'feed' | 'play' | 'battle';

export const QUEST_METRIC_LABELS: Readonly<Record<QuestMetric, string>> = {
  touch: '触摸互动', gift: '赠送礼物', train: '灵能研习', feed: '喂养', play: '一起玩耍', battle: '一起战斗',
};

export interface QuestReward {
  /** 回响碎片。 */
  cores: number;
  /** 亲密度（写入公园状态，0..100 刻度）。 */
  bond: number;
  /** 附赠食物（foodId → 份数）。 */
  foods?: Readonly<Record<string, number>>;
}

export interface QuestDef {
  id: string;
  chainId: string;
  /** 链内序号（从 0 开始）。 */
  index: number;
  name: string;
  desc: string;
  metric: QuestMetric;
  target: number;
  reward: QuestReward;
}

export interface QuestChain {
  id: string;
  name: string;
  desc: string;
  quests: readonly QuestDef[];
}

/** 两条宠物专属任务链。 */
export const QUEST_CHAINS: readonly QuestChain[] = [
  {
    id: 'bond-path',
    name: '羁绊之旅',
    desc: '从陌生到心有灵犀，用互动浇灌感情',
    quests: [
      { id: 'bond-1', chainId: 'bond-path', index: 0, name: '第一次抚摸', desc: '与伙伴进行 3 次触摸互动', metric: 'touch', target: 3, reward: { cores: 20, bond: 4, foods: { 'sweet-berry': 2 } } },
      { id: 'bond-2', chainId: 'bond-path', index: 1, name: '心意礼物', desc: '赠送 2 份礼物给伙伴', metric: 'gift', target: 2, reward: { cores: 35, bond: 6 } },
      { id: 'bond-3', chainId: 'bond-path', index: 2, name: '并肩作战', desc: '与伙伴共同赢得 3 场战斗', metric: 'battle', target: 3, reward: { cores: 60, bond: 8, foods: { 'star-jelly': 1 } } },
    ],
  },
  {
    id: 'training-star',
    name: '研习新星',
    desc: '每次灵能研习都计入总数，按顺序领取奖励',
    quests: [
      { id: 'train-1', chainId: 'training-star', index: 0, name: '初次研习', desc: '累计完成 2 次灵能研习', metric: 'train', target: 2, reward: { cores: 25, bond: 3 } },
      { id: 'train-2', chainId: 'training-star', index: 1, name: '勤学苦练', desc: '累计完成 8 次灵能研习', metric: 'train', target: 8, reward: { cores: 45, bond: 5, foods: { 'honey-cake': 2 } } },
      { id: 'train-3', chainId: 'training-star', index: 2, name: '意志试炼', desc: '累计完成 20 次灵能研习', metric: 'train', target: 20, reward: { cores: 80, bond: 10 } },
    ],
  },
];

const ALL_QUESTS: readonly QuestDef[] = QUEST_CHAINS.flatMap((chain) => chain.quests);
const TRAINING_QUESTS = ALL_QUESTS.filter(quest => quest.metric === 'train');
const TRAINING_GOAL = Math.max(...TRAINING_QUESTS.map(quest => quest.target));

export function questById(id: string): QuestDef | undefined {
  return ALL_QUESTS.find((quest) => quest.id === id);
}

/* ---------------- 状态容器 ---------------- */

export interface DiaryEntry {
  day: string;
  text: string;
}

export interface QuestState {
  /** 已计入委托的研习次数，封顶于末档。旧档缺省时按分段进度迁移。 */
  trainingCredit: number;
  /** questId → 已完成进度（封顶 target）。 */
  progress: Record<string, number>;
  /** questId → 完成日期（存在即已完成）。 */
  completed: Record<string, string>;
  /** 宠物日记（新条目在前，最多 60 条）。 */
  diary: DiaryEntry[];
}

export const DIARY_MAX = 60;

export function emptyQuestState(): QuestState {
  return { progress: {}, completed: {}, diary: [], trainingCredit: 0 };
}

function todayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** 旧档的个体实绩可能比委托进度多（延后领奖、第二次写入中断）。 */
function recordedSessions(training: unknown): number {
  const metas = (training as { metas?: unknown } | undefined)?.metas;
  if (!metas || typeof metas !== 'object' || Array.isArray(metas)) return 0;
  let count = 0;
  for (const meta of Object.values(metas)) {
    const value = meta?.totalSessions;
    if (Number.isSafeInteger(value) && value > 0) count += value;
    if (count >= TRAINING_GOAL) return TRAINING_GOAL;
  }
  return count;
}

function setTrainingCredit(state: QuestState, total: number): void {
  state.trainingCredit = Math.min(total, TRAINING_GOAL);
  for (const quest of TRAINING_QUESTS) {
    if (state.trainingCredit || quest.id in state.progress) {
      state.progress[quest.id] = Math.min(quest.target, state.trainingCredit);
    }
  }
}

/** 迁移仅读取已有证据，保留完成日期，不自动发奖。 */
export function readQuestState(raw: unknown, training?: unknown): QuestState {
  const state = emptyQuestState();
  const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  if (source.progress && typeof source.progress === 'object') {
    for (const quest of ALL_QUESTS) {
      const value = (source.progress as Record<string, unknown>)[quest.id];
      if (Number.isInteger(value) && (value as number) >= 0) {
        state.progress[quest.id] = Math.min(quest.target, value as number);
      }
    }
  }
  if (source.completed && typeof source.completed === 'object') {
    for (const quest of ALL_QUESTS) {
      const value = (source.completed as Record<string, unknown>)[quest.id];
      if (typeof value === 'string' && value) state.completed[quest.id] = value;
    }
  }
  if (Array.isArray(source.diary)) {
    state.diary = source.diary
      .filter((entry): entry is DiaryEntry => Boolean(entry) && typeof entry === 'object'
        && typeof (entry as DiaryEntry).day === 'string' && typeof (entry as DiaryEntry).text === 'string')
      .slice(0, DIARY_MAX);
  }
  // 旧制按领奖后新做的次数逐段计数；新版的三个进度条共享同一总数，不能再求和。
  const saved = source.trainingCredit;
  let credit = 0;
  if (typeof saved === 'number' && Number.isSafeInteger(saved) && saved >= 0) {
    credit = saved;
  } else {
    for (const quest of TRAINING_QUESTS) {
      if (state.completed[quest.id]) credit += quest.target;
      else {
        credit += state.progress[quest.id] ?? 0;
        break;
      }
    }
  }
  setTrainingCredit(state, Math.max(credit, recordedSessions(training)));
  return state;
}

function readGameRecord(): Record<string, unknown> {
  const raw = readSaveRecord('game');
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

export function getQuestState(): QuestState {
  const record = readGameRecord();
  return readQuestState(record.petQuest, record.petTraining);
}

function commitQuest(state: QuestState, apply?: (record: Record<string, unknown>) => void): void {
  const record = readGameRecord();
  record.petQuest = state;
  apply?.(record);
  writeSaveRecord('game', record);
}

/* ---------------- 任务查询 ---------------- */

export type QuestStatus = 'locked' | 'active' | 'claimable' | 'done';

export interface QuestView {
  def: QuestDef;
  status: QuestStatus;
  progress: number;
}

/** 链内解锁规则：前置任务已完成（或本身就是第一个）。 */
function isUnlocked(quest: QuestDef, state: QuestState): boolean {
  if (quest.index === 0) return true;
  const chain = QUEST_CHAINS.find((item) => item.id === quest.chainId);
  const prev = chain?.quests[quest.index - 1];
  return Boolean(prev && state.completed[prev.id]);
}

/** 全部任务的当前视图（UI 直接渲染）。 */
export function questViews(state: QuestState): QuestView[] {
  return ALL_QUESTS.map((def) => {
    const progress = state.progress[def.id] ?? 0;
    let status: QuestStatus = 'locked';
    if (state.completed[def.id]) status = 'done';
    else if (!isUnlocked(def, state)) status = 'locked';
    else status = progress >= def.target ? 'claimable' : 'active';
    return { def, status, progress };
  });
}

/* ---------------- 进度上报与领取 ---------------- */

/** 由调用者在同一笔存档写入中提交。此时个体实绩已包含本次研习，不能再叠加一次。 */
export function applyTrainingProgress(record: Record<string, unknown>, amount = 1): string[] {
  if (!Number.isSafeInteger(amount) || amount <= 0) return [];
  const state = readQuestState(record.petQuest);
  const before = state.trainingCredit;
  setTrainingCredit(state, Math.max(before + amount, recordedSessions(record.petTraining)));
  if (before === state.trainingCredit) return [];
  record.petQuest = state;
  return TRAINING_QUESTS.filter(quest => quest.target > before).map(quest => quest.id);
}

/** 研习全程累计，其他任务仅在解锁后计数。 */
export function reportQuestProgress(metric: QuestMetric, amount: number): string[] {
  if (!Number.isFinite(amount) || amount <= 0) return [];
  if (metric === 'train') {
    const record = readGameRecord();
    const touched = applyTrainingProgress(record, Math.floor(amount));
    if (touched.length) writeSaveRecord('game', record);
    return touched;
  }
  const state = getQuestState();
  const touched: string[] = [];
  for (const def of ALL_QUESTS) {
    if (def.metric !== metric) continue;
    if (state.completed[def.id] || !isUnlocked(def, state)) continue;
    const next = Math.min(def.target, (state.progress[def.id] ?? 0) + Math.floor(amount));
    if (next !== (state.progress[def.id] ?? 0)) {
      state.progress[def.id] = next;
      touched.push(def.id);
    }
  }
  if (touched.length) commitQuest(state);
  return touched;
}

export interface QuestClaimResult {
  ok: boolean;
  message: string;
  reward?: QuestReward;
}

/**
 * 领取任务奖励：碎片入账；亲密度写入公园状态并同步成就刻度；食物入账；
 * 同时自动写一条宠物日记。petId 缺省时亲密度奖励发给存档中第一位已拥有的伙伴。
 */
export function claimQuest(questId: string, petId?: string): QuestClaimResult {
  const def = questById(questId);
  if (!def) return { ok: false, message: '没有这个任务' };
  const state = getQuestState();
  if (state.completed[questId]) return { ok: false, message: '这个任务已经完成过了' };
  if (!isUnlocked(def, state)) return { ok: false, message: '先完成前面的任务吧' };
  if ((state.progress[questId] ?? 0) < def.target) return { ok: false, message: '任务还没有完成' };

  const record = readGameRecord();
  const companions = record.companions;
  let target = petId;
  if (!target || !(companions && typeof companions === 'object'
      && companionById(target) && Number((companions as Record<string, unknown>)[target]) >= 1)) {
    target = undefined;
    if (companions && typeof companions === 'object') {
      for (const [id, rank] of Object.entries(companions as Record<string, unknown>)) {
        if (companionById(id) && Number(rank) >= 1) { target = id; break; }
      }
    }
  }

  state.completed[questId] = todayKey();
  const reward = def.reward;
  const cores = typeof record.cores === 'number' && Number.isFinite(record.cores) ? record.cores : 0;
  record.cores = cores + reward.cores;

  if (target) {
    const petPark = record.petPark && typeof record.petPark === 'object'
      ? { ...(record.petPark as Record<string, unknown>) } : {};
    const pets = petPark.pets && typeof petPark.pets === 'object'
      ? { ...(petPark.pets as Record<string, unknown>) } : {};
    const pet = pets[target] && typeof pets[target] === 'object'
      ? { ...(pets[target] as Record<string, unknown>) } : {};
    const bond = clampBond((Number(pet.bond) || 0) + reward.bond);
    pet.bond = bond;
    pets[target] = pet;
    petPark.pets = pets;
    if (reward.foods) {
      const food = petPark.food && typeof petPark.food === 'object'
        ? { ...(petPark.food as Record<string, unknown>) } : {};
      for (const [foodId, count] of Object.entries(reward.foods)) {
        food[foodId] = (Number(food[foodId]) || 0) + count;
      }
      petPark.food = food;
    }
    record.petPark = petPark;
    writeSharedBond(record, target, bond);
    const petName = companionById(target)?.name ?? '伙伴';
    state.diary.unshift({ day: todayKey(), text: `和${petName}完成了「${def.name}」，回忆又厚了一页` });
  } else {
    state.diary.unshift({ day: todayKey(), text: `完成了任务「${def.name}」` });
  }
  state.diary = state.diary.slice(0, DIARY_MAX);
  // 同一事务里把碎片/公园亲密度/成就刻度一并写回，避免两次落盘。
  commitQuest(state, (next) => {
    next.cores = record.cores;
    if (record.petPark) next.petPark = record.petPark;
    if (record.bond) next.bond = record.bond;
  });
  return {
    ok: true,
    reward,
    message: `任务「${def.name}」完成！获得 ${reward.cores} 回响碎片、亲密度 +${reward.bond}`
      + (reward.foods ? `、${Object.entries(reward.foods).map(([id, n]) => `${foodName(id)} ×${n}`).join('、')}` : ''),
  };
}

function foodName(foodId: string): string {
  const names: Record<string, string> = { 'sweet-berry': '甜浆果', 'honey-cake': '蜂蜜蛋糕', 'star-jelly': '星屿果冻' };
  return names[foodId] ?? foodId;
}

/* ---------------- 宠物日记 ---------------- */

/** 追加一条日记（其他系统记录重要时刻用），新条目在前。 */
export function addDiary(text: string): void {
  if (!text) return;
  const state = getQuestState();
  state.diary.unshift({ day: todayKey(), text });
  state.diary = state.diary.slice(0, DIARY_MAX);
  commitQuest(state);
}

/** 读取日记（新条目在前）。 */
export function readDiary(): DiaryEntry[] {
  return getQuestState().diary;
}

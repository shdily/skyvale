import { useSyncExternalStore } from 'react';

/**
 * i18n — 界面语言三层记忆：显式选择 → localStorage → 浏览器语言。
 * 选择一次，永久生效（用户要求："默认选择后长期记忆到浏览器中"）。
 *
 * 范围说明：v1 覆盖界面骨架（导航/首页/开始页/地图页头/404/页脚/控件）；
 * 章节字幕与知识卡正文仍是中文，随版本逐步翻译（见 README 路线图）。
 */

export type Lang = 'zh' | 'en' | 'ja';

export const LANG_LABEL: Record<Lang, string> = {
  zh: '中文',
  en: 'English',
  ja: '日本語',
};

const STORAGE_KEY = 'mtlab.lang.v1';
const SUPPORTED: Lang[] = ['zh', 'en', 'ja'];

let current: Lang = detect();
const listeners = new Set<() => void>();

function detect(): Lang {
  if (typeof localStorage !== 'undefined') {
    try {
      const stored = localStorage.getItem(STORAGE_KEY) as Lang | null;
      if (stored && SUPPORTED.includes(stored)) return stored;
    } catch {
      /* ignore */
    }
  }
  if (typeof navigator !== 'undefined') {
    const primary = (navigator.language || 'zh-CN').toLowerCase();
    if (primary.startsWith('zh')) return 'zh';
    if (primary.startsWith('ja')) return 'ja';
    if (primary.startsWith('en')) return 'en';
  }
  return 'zh';
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  if (!SUPPORTED.includes(lang) || lang === current) return;
  current = lang;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* ignore */
    }
  }
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
  emit();
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    () => current,
    () => 'zh' as Lang,
  );
}

/* ------------------------------------------------------------ dictionaries */

type Dict = Record<string, string>;

const zh: Dict = {
  'nav.learn': '学习主线',
  'nav.atlas': '知识地图',
  'nav.lab': '实验区',
  'nav.pipeline': '拖拽管线',
  'nav.code': '源码拆解',
  'nav.next': '下一章',
  'nav.nextCard': '下一章（先读卡）',
  'mode.simple': '简易',
  'mode.expert': '精英',
  'lang.label': '语言',
  'home.kicker': 'MODEL TRAINING, MADE VISIBLE',
  'home.title1': '让「训练」',
  'home.title2': '看得见。',
  'home.lede': '前向、反向、损失下降，都搬进可以拖动的三维场景。不用先学微积分——拖一辆小车，就把学习率试出来了。',
  'home.cta': '开始学习',
  'home.cta2': '直接看 1.3 实验',
  'home.note': '纯前端运行 · 无需注册 · 数据不出本机',
  'home.doors.kicker': 'THREE DOORS',
  'home.doors.title': '你想从哪儿进来？',
  'home.doors.note': '三条路通向同一个地方。选错也没关系，任何一页都能跳回主线。',
  'home.tracks.kicker': 'COURSE MAP',
  'home.tracks.title': '三阶主线',
  'home.tracks.note': '每章一个可交互场景。灰色章节尚未开放——我们不做空壳。',
  'home.footer.license': '公益开源 · 永久免费 · 代码 MIT / 内容 CC BY-SA 4.0',
  'resume.text': '上次学到',
  'resume.done': '（自检已完成）',
  'resume.cta': '继续',
  'nf.title1': '这个页面',
  'nf.title2': '不存在',
  'nf.lede': '学习主线从这里开始。三条路通向同一个地方，选错也没关系。',
  'nf.cta': '回到首页',
  'nav.world': '知识海洋',
  'world.title': '训练师航海日志',
  'world.phase.cruising': '自由巡航',
  'world.phase.approaching': '接近岛屿',
  'world.exit': '平面模式',
  'world.loading': '正在生成海洋与岛屿…',
  'world.island.gradientCanyon': '梯度峡谷岛',
  'world.island.desc': '这座岛的地形就是 1.3 章的损失曲面——飞过去看看，进岛后亲手把学习率试出来。',
  'world.badge.todo': '待探索',
  'world.badge.done': '已点亮',
  'world.action.approach': '自动领航前往',
  'world.action.enter': '进岛学习（1.3 章）',
  'world.action.back': '返回巡航',
  'world.hint.full': 'W A S D 移动 · 拖动画面转向 · 滚轮滑行 · Q/E 升降 · Esc 返回',
  'world.hint.reduced': '已按「减少动态效果」静止海面：点「自动领航前往」即可瞬移观岛。',
  'world.sr.status': '当前位置：起步群岛海域，前方是梯度峡谷岛。',
  'world.sr.done': '该章自检已完成，航路已点亮。',
  'world.sr.todo': '该章尚未完成，进岛即可开始学习。',
  'world.fallback.title': '晴岚物语 · 轻量地图',
  'world.fallback.body': '当前浏览器无法绘制三维场景。可以在地图上选课，学习进度会保留。',
  'world.fallback.software': '当前使用软件绘制。地图可直接选课，探索与宠物对战需进入三维世界。',
  'world.fallback.chapter': '进入章节',
  'world.fallback.retry': '尝试三维模式',
  'world.fallback.home': '回到首页',
  'world.phase.cockpit': '驾驶舱',
  'world.sector.desc': '三片海域对应三阶课程。打开航海日志选一座岛，或沿发光航路自由巡航——每完成一章，海面就多一片秩序。',
  'world.action.pick': '打开航海日志',
  'world.action.card': '读知识卡',
  'world.action.cockpit': '进入驾驶舱',
  'world.island.desc.live': '这座岛有可动手的三维实验——进岛后亲手把学习率试出来。',
  'world.island.desc.card': '这座岛的知识卡已就绪：先读卡通关，三维实验正在建设中。',
  'world.log.title': '航海日志',
  'world.log.lit': '已点亮',
  'world.log.card': '知识卡',
  'world.cosmos.off': '关闭星空',
  'world.cosmos.on': '开启星空',
  'world.cockpit.title': '训练驾驶舱',
  'world.cockpit.desc': '全息屏上是真实的梯度下降回放。拧学习率旋钮：步子太大，远方会聚起 NaN 风暴；调回来，风暴退散——这就是挑战 C02。',
  'world.cockpit.lr': '步子大小（学习率）',
  'world.cockpit.exit': '离开驾驶舱',
  'world.cockpit.diverged': '发散了！步子太大——把旋钮调小，修复这次 NaN 风暴。',
  'world.quest.title': '挑战关',
  'world.quest.c01.title': 'C01 三分钟教会认数字',
  'world.quest.c01.desc': '500 步内测试准确率 ≥85%',
  'world.quest.c02.title': 'C02 修复一次爆炸',
  'world.quest.c02.desc': '触发 NaN 后只改一处就修好',
  'world.quest.c08.title': 'C08 峡谷行者',
  'world.quest.c08.desc': '让小车在峡谷中到达谷底',
};

const en: Dict = {
  'nav.learn': 'Curriculum',
  'nav.atlas': 'Knowledge Map',
  'nav.lab': 'Lab',
  'nav.pipeline': 'Pipeline',
  'nav.code': 'Code Walkthrough',
  'nav.next': 'Next',
  'nav.nextCard': 'Next (read card)',
  'mode.simple': 'Simple',
  'mode.expert': 'Expert',
  'lang.label': 'Language',
  'home.kicker': 'MODEL TRAINING, MADE VISIBLE',
  'home.title1': 'Watch training',
  'home.title2': 'happen.',
  'home.lede': 'Forward pass, backprop and falling loss — all inside draggable 3D scenes. No calculus prerequisite: drag a cart and feel what a learning rate really does.',
  'home.cta': 'Start learning',
  'home.cta2': 'Open experiment 1.3',
  'home.note': 'Runs fully in your browser · no sign-up · data never leaves this device',
  'home.doors.kicker': 'THREE DOORS',
  'home.doors.title': 'Where do you want to come in?',
  'home.doors.note': 'All three roads reach the same place. Wrong turn? Every page jumps back to the main line.',
  'home.tracks.kicker': 'COURSE MAP',
  'home.tracks.title': 'Three stages',
  'home.tracks.note': 'Every chapter ships one interactive scene. Grey chapters are not open yet — we do not ship empty shells.',
  'home.footer.license': 'Free & open source · MIT code / CC BY-SA 4.0 content',
  'resume.text': 'Last visited',
  'resume.done': '(self-check done)',
  'resume.cta': 'Resume',
  'nf.title1': 'This page',
  'nf.title2': 'does not exist',
  'nf.lede': 'The curriculum starts here. Three roads, one destination — a wrong turn is fine.',
  'nf.cta': 'Back home',
  'nav.world': 'Knowledge Ocean',
  'world.title': "Trainer's Logbook",
  'world.phase.cruising': 'Cruising',
  'world.phase.approaching': 'Approaching island',
  'world.exit': 'Flat mode',
  'world.loading': 'Generating the ocean and islands…',
  'world.island.gradientCanyon': 'Gradient Canyon Island',
  'world.island.desc': "This island's terrain IS the loss surface from chapter 1.3 — fly over, then go inside and feel what a learning rate does.",
  'world.badge.todo': 'Unexplored',
  'world.badge.done': 'Lit up',
  'world.action.approach': 'Auto-pilot there',
  'world.action.enter': 'Enter island (ch. 1.3)',
  'world.action.back': 'Back to cruise',
  'world.hint.full': 'W A S D move · drag to look · wheel to glide · Q/E altitude · Esc back',
  'world.hint.reduced': 'Reduced motion is on: the sea is frozen. Use auto-pilot to jump to the island.',
  'world.sr.status': 'You are in the Starter Archipelago. Gradient Canyon Island lies ahead.',
  'world.sr.done': 'Chapter self-check complete — the route is lit.',
  'world.sr.todo': 'Chapter not yet complete. Enter the island to start learning.',
  'world.fallback.title': 'Skyvale · Map',
  'world.fallback.body': '3D rendering is unavailable. Pick a chapter here to continue learning.',
  'world.fallback.software': 'Software rendering detected. Pick a chapter here or try 3D for exploration and pet battles.',
  'world.fallback.chapter': 'Open chapter',
  'world.fallback.retry': 'Try 3D',
  'world.fallback.home': 'Back home',
  'world.phase.cockpit': 'Cockpit',
  'world.sector.desc': 'Three seas, three course stages. Pick an island from the voyage log, or cruise the glowing currents — every completed chapter turns chaos into order.',
  'world.action.pick': 'Open voyage log',
  'world.action.card': 'Read knowledge card',
  'world.action.cockpit': 'Enter cockpit',
  'world.island.desc.live': 'This island has a hands-on 3D experiment — go inside and feel what a learning rate does.',
  'world.island.desc.card': 'The knowledge card for this island is ready: read it to pass; the 3D lab is under construction.',
  'world.log.title': 'Voyage log',
  'world.log.lit': 'lit',
  'world.log.card': 'card',
  'world.cosmos.off': 'Hide cosmos',
  'world.cosmos.on': 'Show cosmos',
  'world.cockpit.title': 'Training cockpit',
  'world.cockpit.desc': 'The hologram replays a real gradient-descent run. Turn the lr knob: too big and a NaN storm gathers on the horizon; dial it back and the storm dissolves — that is quest C02.',
  'world.cockpit.lr': 'Step size (learning rate)',
  'world.cockpit.exit': 'Leave cockpit',
  'world.cockpit.diverged': 'Diverged! Steps too big — dial the knob down and fix this NaN storm.',
  'world.quest.title': 'Quests',
  'world.quest.c01.title': 'C01 Teach digits in 3 minutes',
  'world.quest.c01.desc': 'Test accuracy ≥85% within 500 steps',
  'world.quest.c02.title': 'C02 Fix one explosion',
  'world.quest.c02.desc': 'Trigger NaN, then fix it with one change',
  'world.quest.c08.title': 'C08 Canyon walker',
  'world.quest.c08.desc': 'Get the cart to the valley floor',
};

const ja: Dict = {
  'nav.learn': '学習コース',
  'nav.atlas': 'ナレッジマップ',
  'nav.lab': '実験室',
  'nav.pipeline': 'パイプライン',
  'nav.code': 'ソース解説',
  'nav.next': '次の章',
  'nav.nextCard': '次の章（カード）',
  'mode.simple': 'かんたん',
  'mode.expert': 'エキスパート',
  'lang.label': '言語',
  'home.kicker': 'MODEL TRAINING, MADE VISIBLE',
  'home.title1': '「学び」を',
  'home.title2': '見える化。',
  'home.lede': '順伝播・逆伝播・損失の低下を、動かせる 3D シーンに収めました。微積分の知識は不要——台車を引っ張れば、学習率の正体が手でわかります。',
  'home.cta': '学習を始める',
  'home.cta2': '1.3 の実験を開く',
  'home.note': 'ブラウザだけで完結 · 登録不要 · データは端末から出ません',
  'home.doors.kicker': 'THREE DOORS',
  'home.doors.title': 'どこから入りますか？',
  'home.doors.note': '三条の道は同じ場所に続きます。迷っても、どのページからでも本線に戻れます。',
  'home.tracks.kicker': 'COURSE MAP',
  'home.tracks.title': '三つのステージ',
  'home.tracks.note': '各章にインタラクティブなシーンを用意。灰色の章は未公開です。',
  'home.footer.license': '無償・オープンソース · MIT / CC BY-SA 4.0',
  'resume.text': '前回は',
  'resume.done': '（セルフチェック済み）',
  'resume.cta': '再開',
  'nf.title1': 'このページは',
  'nf.title2': '存在しません',
  'nf.lede': '学習はここから。三条の道、一つの目的地。',
  'nf.cta': 'ホームへ',
  'nav.world': '知識の海',
  'world.title': 'トレーナー航海日誌',
  'world.phase.cruising': '自由巡航',
  'world.phase.approaching': '島に接近中',
  'world.exit': 'フラットモード',
  'world.loading': '海と島を生成しています…',
  'world.island.gradientCanyon': '勾配峡谷の島',
  'world.island.desc': 'この島の地形は 1.3 章の損失曲面そのもの。飛んで眺めたら、島に入って学習率を手で試そう。',
  'world.badge.todo': '未探索',
  'world.badge.done': '点灯済み',
  'world.action.approach': '自動操縦で向かう',
  'world.action.enter': '島に入る（1.3 章）',
  'world.action.back': '巡航に戻る',
  'world.hint.full': 'W A S D 移動 · ドラッグで視点 · ホイールで滑走 · Q/E 昇降 · Esc 戻る',
  'world.hint.reduced': '「動きを減らす」設定により海は静止しています。自動操縦で島へ移動できます。',
  'world.sr.status': '現在地：スタート群島海域。前方に勾配峡谷の島があります。',
  'world.sr.done': 'この章のセルフチェックは完了済み。航路が点灯しています。',
  'world.sr.todo': 'この章は未完了です。島に入って学習を始められます。',
  'world.fallback.title': '晴嵐物語 · 軽量マップ',
  'world.fallback.body': '3D 描画を利用できません。地図で章を選ぶと学習を続けられます。',
  'world.fallback.software': 'ソフトウェア描画を使用中です。探索とペットバトルには3Dモードが必要です。',
  'world.fallback.chapter': '章を開く',
  'world.fallback.retry': '3Dモードを試す',
  'world.fallback.home': 'ホームへ',
  'world.phase.cockpit': 'コックピット',
  'world.sector.desc': '三つの海は三つのステージ。航海日誌から島を選ぶか、光る航路を巡航しよう。章を完了するたびに、混沌が秩序に変わります。',
  'world.action.pick': '航海日誌を開く',
  'world.action.card': '知識カードを読む',
  'world.action.cockpit': 'コックピットに入る',
  'world.island.desc.live': 'この島には実際に動かせる 3D 実験があります。中に入って学習率を手で試そう。',
  'world.island.desc.card': 'この島の知識カードは準備済み。読んでクリアしよう。3D 実験は建設中です。',
  'world.log.title': '航海日誌',
  'world.log.lit': '点灯',
  'world.log.card': 'カード',
  'world.cosmos.off': '星空を隠す',
  'world.cosmos.on': '星空を表示',
  'world.cockpit.title': '訓練コックピット',
  'world.cockpit.desc': 'ホログラムは本物の勾配降下リプレイ。学習率ノブを回そう：大きすぎると NaN の嵐が集まり、戻すと嵐は消える——これがクエスト C02。',
  'world.cockpit.lr': '歩幅（学習率）',
  'world.cockpit.exit': 'コックピットを出る',
  'world.cockpit.diverged': '発散しました！歩幅が大きすぎます。ノブを小さくして NaN の嵐を修復しよう。',
  'world.quest.title': 'クエスト',
  'world.quest.c01.title': 'C01 三分で数字を教える',
  'world.quest.c01.desc': '500 ステップ以内にテスト精度 ≥85%',
  'world.quest.c02.title': 'C02 爆発を一度修復',
  'world.quest.c02.desc': 'NaN を起こし、一箇所の変更で修復',
  'world.quest.c08.title': 'C08 峡谷の歩き手',
  'world.quest.c08.desc': '台車を谷底へ届ける',
};

const DICTS: Record<Lang, Dict> = { zh, en, ja };

export function t(key: string, lang: Lang = current): string {
  return DICTS[lang][key] ?? DICTS.zh[key] ?? key;
}

/** React hook: reactive translate — re-renders when the language changes. */
export function useT(): (key: string) => string {
  const lang = useLang();
  return (key: string) => t(key, lang);
}

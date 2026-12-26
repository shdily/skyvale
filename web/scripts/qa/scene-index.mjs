// Read the same registries used by the hash router, the map and the station UI.
// Write the Markdown inventory to stdout so local observations stay separate.
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const vite = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom', publicDir: false,
});
const load = path => vite.ssrLoadModule('/src/' + path);
const data = async path => JSON.parse(await readFile(path + '.json', 'utf8'));
const rpg = file => data('src/world/rpg/' + file);
const line = console.log;
const row = (...cells) => line('|' + cells.map(c => String(c).replaceAll('|', '／')).join('|') + '|');
const table = (...headers) => { row(...headers); row(...headers.map(() => '---')); };
const xz = p => [p[0], p.at(-1)].join(', ');
try {
  const { WORLD_ISLANDS, WORLD_ROUTES } = await load('world/graph/worldContent.ts');
  const { SETTLEMENTS, FRONTIER_SITES } = await load('world/graph/outerRanges.ts');
  const { merchants, courtiers } = await load('world/render/citizens.ts');
  const { EXPEDITION_PLACES } = await load('world/graph/expeditionLayout.ts');
  const { ADVENTURE_CAMPS, ADVENTURE_GATES } = await load('world/render/adventureLocations.ts');
  const { stationModel } = await load('world/theater/stationModels.ts');
  const { CHAPTER_SIM_SPECS } = await load('world/theater/chapterSimSpecs.ts');
  const { ATLAS_CONCEPTS } = await load('features/atlas/atlasData.ts');
  const { CONCEPT_ANIMS, CONCEPT_STEPS } = await load('features/atlas/anim/registry.tsx');
  const count = WORLD_ISLANDS.reduce((n, s) => n + stationModel(s.chapterId).choices.length, 0);
  line('# 晴岚物语可进入场景与演示清单\n');
  line('按 src/app/router.ts、WorldPage、worldContent 与实际注册表生成。脚本为 scripts/qa/scene-index.mjs。坐标均为世界 X、Z。图中站点间有 ' + WORLD_ROUTES.length + ' 条顺序连接。原入口的解锁条件仍然有效。实际通关与画面证据见[画质修复进度](画质修复进度.md)。未逐项列证的地点均待实走。\n');
  line('## 开放世界与支线\n');
  line('从 #/world 进入。weather 可指定天气，trial=forgetting 对应遗忘试炼。下表坐标为场景锚点，实际落点另受坡度、障碍与路线控制。\n');
  table('类型','名称或 ID','X, Z','现场检查');
  for (const [s,c] of Object.entries(ADVENTURE_CAMPS)) row('营地',s,[c.x,c.z],'营帐、屋脊、复活与回程');
  for (const g of ADVENTURE_GATES) row('渡门',g.from + ' → ' + g.to,[g.x,g.z],'门洞、解锁前后、跨区长帧');
  for (const e of SETTLEMENTS) row('城镇',e.name,[e.x,e.z],e.hint);
  for (const e of FRONTIER_SITES) row('山海地标',e.name,[e.x,e.z],'落点、朝向与通行');
  for (const p of [...merchants,...courtiers]) row('当地居民',p.name,[p.x,p.z],p.district+' · 靠近交谈');
  for (const e of EXPEDITION_PLACES) row('远眺点', e.name, [e.x,e.z], '岸坡、分层、植被、河道与步道');
  for (const e of await rpg('fieldTrialContent')) row('试炼', e.name,[e.x,e.z]+' → '+[e.endX,e.endZ], e.routeHint);
  for (const e of await rpg('habitatContent')) row('栖地',e.name,[e.x,e.z],e.cue);
  for (const e of await rpg('residents')) row('居民',e.name,xz(e.position),'对话与章节 ' + e.chapters.join('、'));
  for (const e of await rpg('adversaries')) row(e.isBoss ? '首领' : '巡逻',e.name,xz(e.patrolCenter),e.archetype + ' · 材质、技能与地形');
  line('\n## 秘境原入口\n');
  line('可通过地图门印互动。#/world?sanctuary= 后接 ID 也会走权限判断。下列位置来自 sanctuaryContent，和入口外两米的测试起点分开。\n');
  table('ID','界面名','门印 X, Z','能力','机关','首通晶片 / XP');
  for (const e of await rpg('sanctuaryContent')) row(e.id,e.name,[e.entryX,e.entryZ],e.requiredAbility,e.knowledgeLabel,[e.firstClearShards,e.firstClearXp].join(' / '));
  line('\n## ' + WORLD_ISLANDS.length + ' 个世界站点及 ' + count + ' 个可选档位\n');
  line('每行的章节号都可接在 #/world?node= 或 #/chapter/ 后，前者由 questStation 解析，后者由 ChapterPage 分派。站点档位来自 stationModels。现场投影的四步来自 chapterSimSpecs，二者都保留独立的交互验收项。3.9 虽然不计入课程完成分母，仍有入口。\n');
  table('章节','站点与主要对象','X, Z','站点操作','投影步骤');
  for (const s of WORLD_ISLANDS) {
    const id = s.chapterId, model = stationModel(id), spec = CHAPTER_SIM_SPECS[id];
    assert.equal(spec.chapterId, id);
    row(id,s.stationName + ' · ' + s.kind,xz(s.position),model.parameter + ' · ' + model.choices.map(c => c.label).join(' → '),spec.stages.map(t => t.label).join(' → '));
  }
  line('\n## 章节过场及练习\n');
  table('章节','镜头文件','时长（秒）','起始秒及镜头 ID');
  for (const [id, file] of Object.entries({'1.1':'pipeline','1.3':'loss-terrain','2.1':'neural-net','2.2':'cnn'})) {
    const scene = await data('../shared/content/scenes/' + file);
    row(id,file,scene.duration,scene.shots.map(s => s.t + ' ' + s.id).join(' → '));
  }
  line('\n其他章节由 ChapterPage 分派。1.2、2.7 为手写数字实践，3.1、3.2 与 metrics 为误差分析，2.4–2.6 为检测、潮汐与选型，3.4、3.9 为冻结与消融，3.7 和 continual-learning 指向持续学习，3.8 指向诊断。图课程按 content/courses 中含 knowledgeNode 和 sections 的课程分派。另有 moe-frontier、pretraining-alignment、rlhf、retrieval-augmentation 和 distributed-training。\n');
  line('逐处检查选项、数据和当前步骤，复测讲解、暂停、重播、跳过、存档、退出和返回章节。跨区与同伴进化另有 Spark 通讯。#/first、#/pipeline、#/lab?tab=、#/start、#/ 和 #/code 是外围入口，需检查返回路径。\n');
  line('## 图鉴卡片与动画\n');
  table('#/atlas/ 后缀','标题','关联章节','动画步数');
  for (const c of ATLAS_CONCEPTS) {
    assert.equal(!!CONCEPT_ANIMS[c.id], !!CONCEPT_STEPS[c.id]);
    row(c.id,c.title,c.chapters.join('、'),CONCEPT_STEPS[c.id]?.length ?? '无独立注册动画');
  }
  line('\n## 主线顺序与触发对象\n');
  table('主线','目标类型','对象','试炼章节');
  const { MAIN_QUESTS } = await load('world/rpg/rpgContent.ts');
  for (const q of MAIN_QUESTS) row(q.title,q.target.type,q.target.id ?? q.target.label,q.trialChapter ?? '—');
  line('\n以上评分是施工方自己的判读，没有独立盲评。');
} finally {
  await vite.close();
}

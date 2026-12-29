// node scripts/qa/scene-index.mjs [--root WEB_DIRECTORY]
// Read the game registries directly and print a Markdown inventory to stdout.
// The index does not launch a dev server or write files.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { root: { type: 'string' } } });
const src = values.root ? pathToFileURL(resolve(values.root, 'src') + '/') : new URL('../../src/', import.meta.url);
const load = file => import(new URL(file + '.ts', src));
const rpg = file => JSON.parse(readFileSync(new URL('world/rpg/' + file + '.json', src), 'utf8'));
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.startsWith(src.href)) return next(specifier, context);
    let url;
    if (specifier.startsWith('@/')) url = new URL(specifier.slice(2), src);
    else if (specifier.startsWith('.')) url = new URL(specifier, context.parentURL);
    else {
      assert.equal(specifier, 'react', 'Unexpected dependency of the scene inventory');
      return next(specifier, context);
    }
    assert.ok(url.href.startsWith(src.href), url.href);
    const path = url.href.slice(src.href.length);
    assert.match(path, /^(?:app\/router|world\/(?:graph|render|rpg)\/|world\/ui\/fullscreenPlay)/);
    if (!/\.[a-z]+$/i.test(url.pathname)) url.pathname += '.ts';
    return next(url.href, context);
  },
});

// The router installs a hashchange listener on import. Its parser is pure.
globalThis.window = Object.assign(new EventTarget(), { location: { hash: '' } });
const { parseHash } = await load('app/router');
const { WORLD_ISLANDS, WORLD_ROUTES, islandById, islandByChapterId, stationNumber, sectorOfIsland } = await load('world/graph/worldContent');
const { SETTLEMENTS, FRONTIER_SITES } = await load('world/graph/outerRanges');
const { merchants, courtiers } = await load('world/render/citizens');
const { EXPEDITION_PLACES } = await load('world/graph/expeditionLayout');
const { ADVENTURE_CAMPS, ADVENTURE_GATES } = await load('world/render/adventureLocations');
const { SECRET_SITES } = await load('world/graph/secretSites');
const { SKY_ISLANDS } = await load('world/graph/skyCapital');
const { MAIN_QUESTS, WORLD_NPCS, WORLD_ENEMIES, npcById, enemyById } = await load('world/rpg/rpgContent');
hooks.deregister();
delete globalThis.window;

const line = console.log;
const row = (...cells) => {
  assert.ok(cells.every(value => value != null && String(value).trim()), JSON.stringify(cells));
  line('|' + cells.map(c => String(c).replaceAll('|', '／')).join('|') + '|');
};
const table = (...headers) => { row(...headers); row(...headers.map(() => '---')); };
const xz = (x, z) => {
  assert.ok(Number.isFinite(x) && Number.isFinite(z));
  return [x, z].join(', ');
};
const position = e => xz(e.x, e.z);
const vector = p => xz(p[0], p.at(-1));
const link = (key, id) => {
  const hash = '#/world?' + key + '=' + encodeURIComponent(id);
  const route = parseHash(hash);
  assert.equal(route.name, 'world');
  assert.equal(route[key], id);
  return hash;
};
for (const hash of ['', '#/', '#/start', '#/start?node=island-1-4', '#/chapter/1.4', '#/lab', '#/atlas/old']) {
  assert.deepEqual(parseHash(hash), { name: 'world' }, hash);
}
assert.equal(parseHash('#/world').name, 'world');
assert.equal(parseHash('#/world?weather=rain').weather, 'rain');
assert.equal(new Set(WORLD_ISLANDS.map(e => e.id)).size, WORLD_ISLANDS.length);
assert.equal(WORLD_ROUTES.length, WORLD_ISLANDS.length - 1);
for (const [i, edge] of WORLD_ROUTES.entries()) {
  assert.equal(edge.from, WORLD_ISLANDS[i].id);
  assert.equal(edge.to, WORLD_ISLANDS[i + 1].id);
}

line('# 苍岚之境场景与游玩入口\n');
line('从网站根目录或 #/world 进入冒险。旧书签 #/start 也会进入游戏。遗迹间共有 ' + WORLD_ROUTES.length + ' 条顺序连接。入口仍受渡门和能力限制。坐标为场景锚点，实际落点随地形调整。\n');
line('## 开放世界与支线\n');
table('类型','名称或 ID','X, Z','现场检查');
for (const [id,c] of Object.entries(ADVENTURE_CAMPS)) row('营地',id,position(c),'营帐、屋脊、复活与回程');
for (const g of ADVENTURE_GATES) row('渡门',g.from + ' → ' + g.to,position(g),'门洞、解锁前后、跨区长帧');
for (const e of SETTLEMENTS) row('城镇',e.name,position(e),e.hint);
for (const e of FRONTIER_SITES) row('山海地标',e.name,position(e),'落点、朝向与通行');
for (const p of [...merchants,...courtiers]) row('当地居民',p.name,position(p),p.district+' · 靠近交谈');
for (const e of EXPEDITION_PLACES) row('远眺点',e.name,position(e),'岸坡、分层、植被、河道与步道');
for (const e of rpg('fieldTrialContent')) row('试炼',e.name,position(e)+' → '+xz(e.endX,e.endZ),e.routeHint);
for (const e of rpg('habitatContent')) row('栖地',e.name,position(e),e.cue);
for (const e of WORLD_NPCS) row('居民',e.name,vector(e.position),e.role+' · '+e.questHint);
for (const e of WORLD_ENEMIES) row(e.isBoss ? '首领' : '巡逻',e.name,vector(e.patrolCenter),'等级 '+e.level+' · 技能、走位与地形');
for (const e of SECRET_SITES) row('奇遇',e.name,position(e),e.hint);
for (const e of SKY_ISLANDS) row('浮岛',e.name,position(e),'海拔 '+e.y+' 米 · 抵达岛心点亮传送');

line('\n## 秘境门印\n');
table('入口','秘境','门印 X, Z','能力','机关','首通晶片 / XP');
for (const e of rpg('sanctuaryContent')) {
  row(link('sanctuary',e.id),e.name,xz(e.entryX,e.entryZ),e.requiredAbility,e.knowledgeLabel,[e.firstClearShards,e.firstClearXp].join(' / '));
}

line('\n## ' + WORLD_ISLANDS.length + ' 处风印遗迹\n');
line('依次旋转三枚羽尖，全部朝上时点亮遗迹。选择「继续探索」回到跟随视角。\n');
table('地图编号','遗迹','区域','X, Z','入口','线索');
for (const s of WORLD_ISLANDS) {
  assert.equal(islandById(s.id), s);
  assert.equal(islandByChapterId(s.chapterId), s);
  row(stationNumber(s),s.stationName,sectorOfIsland(s).name,vector(s.position),link('node',s.id),s.blurb);
}

line('\n## 主线顺序与触发对象\n');
table('顺序','主线','目标','关联遗迹');
for (const q of MAIN_QUESTS) {
  const { type, id, label } = q.target;
  if (type === 'npc') assert.ok(npcById(id), id);
  if (type === 'enemy') assert.ok(enemyById(id), id);
  if (type === 'station') assert.ok(islandById(id) ?? islandByChapterId(id), id);
  const station = q.trialChapter && islandByChapterId(q.trialChapter);
  if (q.trialChapter) assert.ok(station, q.trialChapter);
  row(q.step,q.title,label,station?.stationName ?? '—');
}
line('\n以上清单由 scripts/qa/scene-index.mjs 读取游戏注册表生成。画面、通行与交互仍需实机验证。');

// From web/: node --single-threaded scripts/qa/player-copy.mjs [--root <checkout>]
// Read-only. Follow game imports, not parked panels, tests or save migration fields.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { root: { type: 'string' } } });
const root = resolve(values.root ?? fileURLToPath(new URL('../../../', import.meta.url)));
const src = join(root, 'web/src');
const ts = createRequire(join(root, 'web/package.json'))('typescript');
const read = file => readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const rules = [
  ['archived entry', /(?:学习|教学|课程|问答)模式|学习遗迹|章节门|课程站|训练实验室|(?:打开|进入|返回|点击|选择|切换到)[「“『 ]*(?:学习首页|课程|实验室|章节地图|开始页|模式选择)|(?:答题|答对题目)(?:后|过关|解锁|才能)|(?:进入|前往|打开)\s*#\/(?:start|study|chapter|lab)\b/],
  ['archived link', /\]\((?:\.\/)?#\/(?:start|study|lab|chapter)(?=[/?)])|^\s*#{1,6}\s+Training lab\s*$|\[Training lab\]\(#training-lab\)|(?:optional|open|switch to) study mode\b/i],
  ['retired form', /人宠合体|(?:伙伴|精灵|宠物|旅人|玩家)(?:进行|完成)?合体|(?:触发|进入|开启|退出|解除|点击)[「“ ]*合体|合体(?:甲翼|按钮|形态|战斗|技能|技|套装)|甲翼套装/],
  ['turn language', /回合制|回合推演|(?:持续|剩余|冷却)\s*[一二两三四五六七八九十\d]+\s*(?:个)?回合|(?:本|每|下|上|第[一二三四五六七八九十\d]+)回合|回合结束时/],
  ['retired trigger', /(?:攒满|积累|积攒|消耗|用掉)\s*[二两三23]\s*点共鸣|共鸣满\s*[二两三23]\s*点|击掌.{0,12}(?:使出|释放|触发)共鸣技/],
  ['invalid control', /(?:按住?|轻按|按下)\s*(?:空格(?:键)?|Space)\s*(?:跳起|跳跃)|(?:按住?|按下)\s*J\s*(?:键)?(?:起飞|闪避)|(?:按住?|按下)\s*E\s*(?:键)?跳跃|[?&]trial=[^\s，。]*.{0,8}(?:自动|直接)(?:开启|启动|开始)试炼/i],
];
const candidate = new RegExp(rules.map(([, pattern]) => pattern.source).join('|'), 'i');

function check(text, line, report) {
  for (const [rule, pattern] of rules) {
    const hit = pattern.exec(text);
    if (hit) report(line, rule, hit[0]);
  }
}

function markdown(text, report) {
  let fence = '', history = 0;
  text.replace(/<!--[\s\S]*?-->/g, match => match.replace(/[^\n]/g, ''))
    .split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      const code = /^(~~~|\x60{3})/.exec(line)?.[1];
      if (code) { if (!fence || fence === code) fence = fence ? '' : code; return; }
      if (fence) return;
      const heading = /^(#+)\s+(.*)/.exec(line);
      if (heading && heading[1].length <= (history || Infinity)) {
        history = /^(?:历史|旧版|旧档|存档说明|开发者复验|验证记录|存档兼容)/.test(heading[2]) ? heading[1].length : 0;
      }
      if (history || /^(?:>\s*)?(?:历史记录|旧版记录|旧档兼容|旧存档|历史版本)/.test(line)) return;
      // Leave external archive links and compatibility notes alone.
      if (/^.*(?:\bstudy\b.{0,4}分支|study branch|branch.{0,4}study\b)/i.test(line)) return;
      check(line.replace(/\]\(https?:[^)]*\)/g, ']').replace(/\x60(?:node |npm |git )[^\x60]+\x60/g, '').replaceAll('\x60', ''), i+1, report);
    });
}

function uiText(file, text, report) {
  if (!candidate.test(text)) return;
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  function visit(node) {
    if (ts.isJsxText(node) || ts.isStringLiteralLike(node) || ts.isTemplateHead(node)
        || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      check(node.text, tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1, report);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
}

// Only current fields shown by TrainerPanel, GymChallengePanel and PetDexModal.
// In particular, gym.challenge.rule is superseded by ruleForGym().desc.
function catalog(name, source, report) {
  const data = JSON.parse(source);
  const show = value => {
    if (typeof value === 'string' && candidate.test(value)) {
      const pos = source.indexOf(JSON.stringify(value));
      check(value, source.slice(0, Math.max(0, pos)).split('\n').length, report);
    }
  };
  if (name === 'petSpeciesExpanded.json') {
    const ids = new Set(Object.values(data.species).flatMap(p => [...p.moves, p.signature]));
    for (const id of ids) show(data.moves[id]?.note);
  } else {
    for (const actor of data.trainers ?? data.gyms.map(g => g.leader))
      for (const line of Object.values(actor.dialogue)) show(line);
  }
}

function selfTest() {
  const rejected = [], record = (_line, kind) => rejected.push(kind);
  markdown('## 远行\n按 `空格` 跳跃\n点「进入学习模式」\n开启合体形态', record);
  uiText('test.tsx', 'const View = () => <p title="击掌释放共鸣技">回合推演</p>', record);
  catalog('trainerContent.json', JSON.stringify({ trainers:[{dialogue:{victory:'第一回合'}}] }), record);
  catalog('petSpeciesExpanded.json', JSON.stringify({ species:{a:{moves:['test']}}, moves:{test:{note:'本回合'}} }), record);
  assert.deepEqual(rejected.sort(), ['archived entry','invalid control','retired form','retired trigger',
    'turn language','turn language','turn language']);
  const clean = () => assert.fail('Unexpected hit on historical text or compatibility fields');
  markdown('## 历史记录\n旧版使用回合制\n## 现在\n```sh\n进入实验室\n```\n<!-- 学习模式 -->\n学习技能，点「击掌」。', clean);
  uiText('test.tsx', '// 开启合体形态\nconst prior = <p>旧版最佳 {turns} 回合</p>', clean);
  catalog('gymLeaders.json', '{"gyms":[{"leader":{"dialogue":{}},"challenge":{"rule":"本回合"}}]}', clean);
  markdown('## 旧档兼容\n学习模式\n### 旧版\n开启合体形态\n## 操作\n进入实验室', record);
  assert.equal(rejected.length, 8, 'Historical headings must not hide the next live section');
  markdown('[旧入口](#/start?guide=1)\n## Training lab', record);
  uiText('moves.ts', "const detail = `护盾持续 2 回合`", record);
  assert.equal(rejected.length, 11);
  markdown('[训练实验室](https://github.com/example/branch) 已迁至 study 分支。', clean);
}
selfTest();

const issues = [], report = file => (line, kind, hit) =>
  issues.push(relative(root, file).split(sep).join('/') + ':' + line + ' [' + kind + '] ' + hit);
const docs = ['README.md','README.zh-CN.md','docs/world-walks.zh-CN.md','docs/contracts/names.md',
  ...['docs/progress','docs/showcase'].flatMap(dir => readdirSync(join(root, dir))
    .filter(name => name.endsWith('.md')).map(name => dir + '/' + name))];
for (const path of docs) {
  const file = join(root, path);
  markdown(read(file), report(file));
}

const modules = new Set([join(src, 'main.tsx')]);
const dataFiles = new Set(['trainerContent.json','gymLeaders.json','petSpeciesExpanded.json']);
let views = 0, catalogs = 0;
for (const file of modules) {
  const source = read(file);
  if (file.endsWith('.json')) {
    const name = file.split(sep).at(-1);
    if (dataFiles.has(name)) { catalog(name, source, report(file)); catalogs++; }
    continue;
  }
  if (file.endsWith('.tsx') || file.includes(sep + 'ui' + sep) || file === join(src, 'world/combat/actionMoves.ts')) {
    uiText(file, source, report(file));
    views++;
  }
  for (const { fileName: id } of ts.preProcessFile(source, true, true).importedFiles) {
    if (!(id.startsWith('.') || id.startsWith('@/'))) continue;
    const path = id.startsWith('@/') ? resolve(src,id.slice(2)) : resolve(dirname(file),id);
    if (!path.startsWith(src + sep)) continue;
    const target = /\.(?:tsx?|json)$/.test(path) ? path :
      ['.ts','.tsx','/index.ts','/index.tsx'].map(ext => resolve(path + ext)).find(existsSync);
    if (target) modules.add(target);
  }
}
assert.ok(views && modules.has(join(src, 'world/WorldPage.tsx')), 'Missing active world UI');
assert.equal(catalogs, dataFiles.size, 'Check the live data sources');
console.log(JSON.stringify({ docs:docs.length, views, catalogs, negativeCases:11, issues:issues.length }));
if (issues.length) { console.error(issues.join('\n')); process.exitCode = 1; }

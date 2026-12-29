// node --single-threaded --v8-pool-size=1 scripts/qa/mobile-settings.mjs
// Exercise the shipping preference store and JSX callbacks. No browser, game
// save, physical vibration device or generated files are involved.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const read = file => readFileSync(new URL('../../src/world/ui/' + file, import.meta.url), 'utf8');
function compile(fileName) {
  const { outputText } = ts.transpileModule(read(fileName), {
    fileName, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const factory = new Function('require', 'exports', 'navigator', 'localStorage', outputText);
  return (modules, navigator, localStorage) => {
    const exports = {};
    factory(name => {
      assert(Object.hasOwn(modules, name), 'Unexpected import ' + name);
      return modules[name];
    }, exports, navigator, localStorage);
    return exports;
  };
}

const store = compile('worldPreferenceStore.ts');
const panel = compile('WorldPreferences.tsx');
const namespace = 'echo-isles.preferences.v1';
function session(original, navigator) {
  let json = typeof original === 'string' ? original : JSON.stringify(original);
  let writes = 0;
  const service = {
    readLocalSetting(key) { assert.equal(key, namespace); return json ?? null; },
    writeLocalSetting(key, value) { assert.equal(key, namespace); json = value; writes++; },
  };
  const api = store({ zustand: require('zustand'), '@/app/SaveService': service }, navigator);
  return { ...api, snapshot: api.useWorldPreferences.getState, saved: () => json, writes: () => writes };
}

const defaults = session().snapshot();
const actions = Object.keys(defaults.keys);
assert.equal(actions.length, 14);
assert.equal(new Set(session().WORLD_INPUT_KEYS).size, 38);
for (const bad of ['{', 'null', '[]', { keys: { jump: 'Ctrl' } }, { keys: { back: 'a' } }]) {
  assert.deepEqual(session(bad).snapshot(), defaults);
}
const prior = session({
  sensitivity: 1.7, captions: 1.2, colors: 'blue-amber',
  keys: { forward: 'i', back: 'o', dodge: 'h', strike: 'j', interact: 'y', workshop: 'v', obsolete: 'm' },
});
assert.equal(prior.writes(), 0);
const old = prior.snapshot();
assert.equal(old.keys.strike, 'j');
assert.equal(old.keys.workshop, 'v');
assert.equal(old.keys.jump, 'b');
assert.equal(new Set(Object.values(old.keys)).size, 14);
assert.equal(old.touchSensitivity, 1.7);
assert.equal(old.battleHand, 'right');
assert.equal(old.buttonScale, 1);
assert(!old.invertY && !old.showFps && !old.haptics && !old.battleContrast);
prior.updateWorldPreferences({ sensitivity: 0.6 });
assert.equal(prior.snapshot().touchSensitivity, 1.7);
assert.equal(prior.snapshot().keys, old.keys);
assert.equal(prior.snapshot().volumes, old.volumes);
assert.deepEqual(session(prior.saved()).snapshot(), prior.snapshot());
const invalid = session({ touchSensitivity: 99, sensitivity: -1, buttonScale: 10, invertY: 'false',
  battleHand: 'other', haptics: 1, battleContrast: {}, showFps: 'yes', captions: 4, volumes: { effects: -1 } });
assert.deepEqual(invalid.snapshot(), { ...defaults, sensitivity: 0.5, touchSensitivity: 2, captions: 1.5,
  volumes: { ...defaults.volumes, effects: 0 } });
let pairs = 0;
for (const from of actions) for (const to of actions) {
  const profile = session();
  const key = defaults.keys[to];
  assert(profile.rebindWorldKey(from, key.toUpperCase()));
  assert.equal(profile.snapshot().keys[to], defaults.keys[from]);
  assert.equal(profile.snapshot().keys[from], key);
  assert.deepEqual(session(profile.saved()).snapshot().keys, profile.snapshot().keys);
  pairs++;
}
for (const bad of ['Escape', 'Tab', 'Alt', 'Ctrl', 'F1', '', 'ab', '中']) {
  assert(!prior.rebindWorldKey('dodge', bad));
}
assert(!prior.rebindWorldKey('unknown', 'x'));
for (const device of [undefined, {}, { vibrate: () => false }, { vibrate: () => { throw Error('denied'); } }]) {
  assert.equal(session({ haptics: true }, device).pulseWorldHaptic(), false);
}

const pulses = [];
const api = session({}, { vibrate: ms => { pulses.push(ms); return true; } });
assert(!api.pulseWorldHaptic());
assert.equal(pulses.length, 0);

// Use the production app and control stores together. The legacy preference
// must neither switch the current game nor survive the next explicit write.
const settingsModule = compile('../../app/settings.ts');
const legacySettings = JSON.stringify({ version: 1, state: {
  gameMode: 'study', mode: 'expert', theme: 'light', motion: 'system', uiEffects: 'solid',
  setGameMode: 'obsolete', setMotion: 'broken',
} });
let savedSettings = legacySettings;
function openAppSettings() {
  const storage = {
    getItem(key) { assert.equal(key, 'mtlab.settings'); return savedSettings; },
    setItem(key, json) { assert.equal(key, 'mtlab.settings'); savedSettings = json; },
  };
  return settingsModule({
    zustand: require('zustand'), 'zustand/middleware': require('zustand/middleware'), './toast': {},
  }, undefined, storage).useSettings;
}
const getSettings = openAppSettings().getState;
assert.equal(getSettings().gameMode, 'adventure');
assert.equal(getSettings().motion, 'system');
assert.equal(typeof getSettings().setMotion, 'function');
assert.equal(savedSettings, legacySettings);
for (const key of ['setGameMode', 'setMode', 'toggleMode']) assert(!Object.hasOwn(getSettings(), key));

// Replay JSX events without mounting a browser or a React renderer.
let slots = [], index = 0, nodes = [];
const hooks = {
  Fragment: Symbol.for('react.fragment'),
  useState(initial) {
    const n = index++;
    if (!(n in slots)) slots[n] = initial;
    return [slots[n], value => { slots[n] = typeof value === 'function' ? value(slots[n]) : value; }];
  },
  useRef(value) { return slots[index++] ??= { current: value }; },
  useLayoutEffect(effect) { effect(); },
};
const { WorldPreferences } = panel({
  react: hooks, 'react/jsx-runtime': require('react/jsx-runtime'),
  '@/app/settings': { useSettings: selector => selector(getSettings()) },
  './worldPreferenceStore': { ...api, useWorldPreferences: api.snapshot },
  './mobile-settings.css': {},
});
function walk(x) {
  if (Array.isArray(x)) return x.map(walk).join('');
  if (x == null || typeof x !== 'object') return typeof x === 'boolean' ? '' : String(x ?? '');
  if (typeof x.type === 'function') return walk(x.type(x.props));
  const text = walk(x.props.children);
  nodes.push({ type: x.type, ...x.props, text });
  return text;
}
const tabs = { touch: '触控', sound: '音画', keys: '按键重映射' };
function render() {
  nodes = [];
  index = 0;
  const text = walk(WorldPreferences());
  const panel = one(n => n.type === 'details');
  assert.equal(panel.className, 'world__preferences');
  assert.equal(one(n => n.type === 'summary').text, '音频与操作设置');
  assert.equal(byLabel('设置分类').role, 'group');
  assert.equal(byLabel('设置分类').text, Object.values(tabs).join(''));
  const active = tabs[panel['data-page']];
  assert.ok(active);
  for (const label of Object.values(tabs)) assert.equal(button(label)['aria-pressed'], label === active);
  assert.equal(getSettings().gameMode, 'adventure');
  assert(!nodes.some(n => n.type === 'a' || n.role === 'link' || n.href || Object.hasOwn(n, 'data-mode')));
  const labels = nodes.flatMap(n => [n.title, n['aria-label'], n.className]).join(' ');
  assert.doesNotMatch(text + labels, /游玩模式|学习模式|冒险模式|切换模式|模式切换|返回启程页|开始界面|学习入口|返回首页|return-mode|journey-mode|#\/start|#\/study/i);
  return text;
}
function one(filter, name = '') {
  const matches = nodes.filter(filter);
  assert.equal(matches.length, 1, name || String(filter));
  return matches[0];
}
const byLabel = label => one(n => n['aria-label'] === label, label);
const action = key => one(n => n['data-action'] === key, key);
const button = label => one(n => n.type === 'button' && n.text === label, label);
const click = label => { button(label).onClick({}); render(); };
const set = (label, value) => {
  const control = byLabel(label);
  if (typeof value === 'boolean') {
    assert.equal(control.role, 'switch');
    assert.equal(control.type, 'checkbox');
    control.onChange({ target: { checked: value } });
    render();
    assert.equal(byLabel(label).checked, value);
  } else {
    if (typeof value === 'number') assert.equal(control.type, 'range');
    control.onChange({ target: { value: String(value), valueAsNumber: value } });
    render();
    assert.equal(byLabel(label).value, value);
  }
};
const openBinding = key => { action(key).onClick({ currentTarget: { focus() {} } }); render(); };
render();
assert.equal(button('触控')['aria-pressed'], true);
assert.equal(byLabel('战斗按键位置').role, 'group');
assert.equal(byLabel('按键大小').role, 'group');
assert.equal(button('右手')['aria-pressed'], true);
assert.equal(button('100%')['aria-pressed'], true);
assert.equal(one(n => n.className === 'wp-sketch')['aria-hidden'], 'true');
click('左手');
assert.equal(button('右手')['aria-pressed'], false);
assert.equal(button('左手')['aria-pressed'], true);
one(n => n.type === 'g' && n.transform?.includes('scale(-1 1)'));
for (const size of [110, 100, 120]) {
  click(size + '%');
  assert.equal(button(size + '%')['aria-pressed'], true);
  assert.equal(api.snapshot().buttonScale, size / 100);
  one(n => n.type === 'g' && n.transform?.endsWith('scale(' + size / 100 + ')'));
}
set('触控灵敏度', 1.8);
set('反转触控 Y 轴', true);
set('高对比战斗预警', true);
assert.equal(byLabel('触控灵敏度')['aria-valuetext'], '1.8 倍');
one(n => n.type === 'g' && n.stroke === '#fff' && n.strokeWidth === 3);
set('触感反馈', true);
assert.deepEqual(pulses, [12]);
assert(api.pulseWorldHaptic(1000));
assert.equal(pulses.at(-1), 40);
click('音画');
set('总音量', 0.75);
set('音乐', 0.3);
set('音效', 0);
set('鼠标灵敏度', 0.7);
set('世界鲜艳度', 1.25);
set('字幕大小', 1.3);
set('显示实时帧率', true);
set('减少动态效果', true);
assert.equal(getSettings().motion, 'reduced');
assert.equal(openAppSettings().getState().motion, 'reduced');
assert.deepEqual(JSON.parse(savedSettings), { version: 1, state: {
  gameMode: 'adventure', mode: 'expert', theme: 'light', motion: 'reduced', uiEffects: 'solid',
} });
one(n => n.type === 'select').onChange({ target: { value: 'blue-amber' } });
const expected = {
  ...defaults, battleHand: 'left', buttonScale: 1.2, touchSensitivity: 1.8, sensitivity: 0.7, captions: 1.3,
  vibrance: 1.25, colors: 'blue-amber', invertY: true, battleContrast: true, haptics: true, showFps: true,
  volumes: { master: 0.75, music: 0.3, effects: 0 },
};
assert.deepEqual(session(api.saved()).snapshot(), expected);

click('按键重映射');
openBinding('jump');
assert.equal(nodes.filter(n => n.type === 'option').length, 38);
set('为跳跃选择按键', 'q');
assert.match(render(), /闪避改用 J/);
assert.equal(api.snapshot().keys.jump, 'j');
click('取消');
assert.deepEqual(api.snapshot(), expected);
openBinding('jump');
set('为跳跃选择按键', 'q');
click('确认互换');
assert.equal(api.snapshot().keys.dodge, 'j');
assert.equal(api.snapshot().keys.jump, 'q');
openBinding('jump');
set('为跳跃选择按键', ' ');
click('确认互换');
assert.equal(api.snapshot().keys.strike, 'q');
assert.equal(api.snapshot().keys.jump, ' ');
openBinding('strike');
const event = key => ({ key, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } });
const physical = event('X');
action('strike').onKeyDown(physical);
assert(physical.prevented && physical.stopped);
assert.equal(api.snapshot().keys.strike, 'x');
openBinding('jump');
const escape = event('Escape');
one(n => n.type === 'details').onKeyDown(escape);
assert(escape.prevented && escape.stopped);
render();
assert(!nodes.some(n => n.type === 'select'));
assert.deepEqual(session(api.saved()).snapshot(), api.snapshot());
click('恢复默认按键');
assert.deepEqual(session(api.saved()).snapshot(), expected);
click('触控');
assert.equal(button('左手')['aria-pressed'], true);
assert.equal(button('120%')['aria-pressed'], true);
assert.equal(byLabel('反转触控 Y 轴').checked, true);
assert.equal(byLabel('触控灵敏度').value, 1.8);
set('触感反馈', false);
assert(!api.pulseWorldHaptic());
const css = read('mobile-settings.css');
for (const token of ['min-height:44px', 'touch-action:manipulation', '(pointer:coarse)', '@container worldPrefs', 'prefers-reduced-motion', 'focus-visible']) {
  assert(css.includes(token), token);
}
console.log(JSON.stringify({ result: 'PASS', gameMode: getSettings().gameMode, tabs: Object.keys(tabs),
  actions: actions.length, pairs, choices: 38,
  profile: namespace, legacyJump: old.keys.jump, touch: expected.touchSensitivity, mouse: expected.sensitivity }));

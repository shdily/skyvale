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
  const factory = new Function('require', 'exports', 'navigator', outputText);
  return (modules, navigator) => {
    const exports = {};
    factory(name => {
      assert(Object.hasOwn(modules, name), 'Unexpected import ' + name);
      return modules[name];
    }, exports, navigator);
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

// The UI uses the real store. Only React's scheduling and the separate app
// motion preference are represented here, so each event can be replayed.
let slots = [], index = 0, nodes = [];
const motion = { motion: 'system', setMotion(value) { motion.motion = value; } };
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
  '@/app/settings': { useSettings: selector => selector(motion) },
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
function render() { nodes = []; index = 0; return walk(WorldPreferences()); }
function one(filter, name = '') {
  const matches = nodes.filter(filter);
  assert.equal(matches.length, 1, name || String(filter));
  return matches[0];
}
const byLabel = label => one(n => n['aria-label'] === label, label);
const action = key => one(n => n['data-action'] === key, key);
const click = label => { one(n => n.type === 'button' && n.text === label, label).onClick({}); render(); };
const set = (label, value) => {
  byLabel(label).onChange({ target: { value, checked: value, valueAsNumber: value } });
  render();
};
const openBinding = key => { action(key).onClick({ currentTarget: { focus() {} } }); render(); };
assert(!render().includes('游玩模式'));
assert.equal(one(n => n.type === 'a' && n.text === '返回启程页').href, '#/start');
assert.equal(one(n => n.type === 'summary').text, '音频与操作设置');
click('左手');
click('120%');
set('触控灵敏度', 1.8);
set('反转触控 Y 轴', true);
set('高对比战斗预警', true);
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
assert.equal(motion.motion, 'reduced');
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
set('触感反馈', false);
assert(!api.pulseWorldHaptic());
const css = read('mobile-settings.css');
for (const token of ['min-height:44px', '@container worldPrefs', 'prefers-reduced-motion', 'focus-visible']) {
  assert(css.includes(token), token);
}
console.log(JSON.stringify({ result: 'PASS', actions: actions.length, pairs, choices: 38,
  profile: namespace, legacyJump: old.keys.jump, touch: expected.touchSensitivity, mouse: expected.sensitivity }));

// node --single-threaded scripts/qa/action-hud.mjs
// A staged HUD can source the host's real catalog and lifecycle helpers with --host=<web>.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import ts from 'typescript';
import postcss from 'postcss';
import { createStore } from 'zustand/vanilla';

const web = fileURLToPath(new URL('../../', import.meta.url));
const host = process.argv.find(x => x.startsWith('--host='))?.slice(7) || web;
const read = (path, base = host) => readFileSync(resolve(base, 'src/world', path), 'utf8');
const hud = read('ui/ActionHud.tsx', web);
const css = postcss.parse(read('ui/action-hud.css', web));
const window = new EventTarget(), document = new EventTarget(), portrait = new EventTarget();
window.matchMedia = () => portrait;
const modules = new Map();
const vibrations = [];
const navigator = { vibrate(ms) { vibrations.push(ms); return true; } };
function load(source, fileName) {
  const compiled = ts.transpileModule(source, {
    fileName, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    reportDiagnostics: true,
  });
  assert.deepEqual(compiled.diagnostics, []);
  const out = {};
  const require = id => {
    assert.ok(modules.has(id), 'unexpected dependency ' + id);
    return modules.get(id);
  };
  Function('require', 'exports', 'window', 'document', 'Element', 'navigator', compiled.outputText)(
    require, out, window, document, Target, navigator);
  return out;
}

class Target extends EventTarget {
  captures = new Set();
  style = {};
  dataset = {};
  attributes = {};
  setPointerCapture(id) {
    if (this.reject) throw new Error('revoked');
    this.captures.add(id);
  }
  hasPointerCapture(id) {
    if (this.revoked) throw new Error('pointer ownership unavailable');
    return this.captures.has(id);
  }
  releasePointerCapture(id) { this.captures.delete(id); }
  setAttribute(k, v) { this.attributes[k] = v; }
  removeAttribute(k) { delete this.attributes[k]; }
  toggleAttribute(k, b) { if (b) this.setAttribute(k, ''); else this.removeAttribute(k); }
  closest() { return this.button; }
  getBoundingClientRect() { this.reads = (this.reads || 0) + 1; return { left: 0, top: 0, width: 100, height: 100 }; }
}
const snapshot = { inventory: { 'heal-low': 2, 'bell-resonance': 3, 'cure-poison': 1 } };
modules.set('@/app/gameState', { useGameState: () => snapshot, getGameSnapshot: () => snapshot });
modules.set('../state/items', load(read('state/items.ts'), 'items.ts'));
modules.set('../combat/battleItems', load(read('combat/battleItems.ts'), 'battleItems.ts'));
modules.set('./playInput', load(read('ui/playInput.ts'), 'playInput.ts'));
modules.set('zustand', { create(init) {
  const store = createStore(init);
  return Object.assign(selector => selector(store.getState()), store);
} });
modules.set('@/app/SaveService', {readLocalSetting: () => null, writeLocalSetting() {}});
const prefs = load(read('ui/worldPreferenceStore.ts'), 'worldPreferenceStore.ts');
modules.set('./worldPreferenceStore', prefs);
modules.set('./action-hud.css', {});
modules.set('../rpg/petStats', { expandedSpeciesById: () => undefined });
modules.set('../rpg/modelCompanions', { companionById: () => undefined });
modules.set('./PartnerMark', {});
modules.set('./SpeciesPortrait', {});
const jsx = (type, props) => ({ type, props });
modules.set('react/jsx-runtime', { jsx, jsxs: jsx, Fragment: 'fragment' });
const slots = [];
let hook = 0;
modules.set('react', {
  useLayoutEffect() {},
  useRef: current => ({ current }),
  useState(value) {
    const i = hook++;
    if (!(i in slots)) slots[i] = typeof value === 'function' ? value() : value;
    return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }];
  },
});
const { bindCombat, bindReadouts, Controls, MedicineCase, ActionHud, PauseNotes } =
  load(hud + '\nexport { bindCombat, bindReadouts, Controls, MedicineCase, PauseNotes };', 'ActionHud.tsx');
const root = new Target(), attack = new Target(), stick = new Target();
root.parentElement = new Target();
attack.dataset.action = 'attack';
stick.dataset.action = 'stick';
stick.firstElementChild = new Target();
root.querySelector = s => s === '.action-hud__stick' ? stick : attack;
const moves = ['bolt','arc','guard','disk','heal','line','dash','bolt'].map((shape, i) => ({
  name: ['回音弹','皎月贝护盾','守心','磐曜重击','轻响叩击','抢拍掠步','和声震荡','稳态护幕'][i],
  shape,id:String(i),cost:i===4?30:0,windup:.8,cd:1.5+i,description:'detail-'+i,
}));
const fighter = (id, hp) => ({
  id, hp, name: id, max: 100, shield: 0, element: '风', skills: moves, cooldowns: moves.map(() => 0),
  afflictions: [], energy: 65,
});
const body = team => ({ active: 0, cast: null, stun: 0, recovery: 0, dodge: 0, poise: 50, maxPoise: 100, team });
const state = {
  player: body([fighter('lead',50),fighter('bench',0),fighter('next',80),fighter('last',100)]),
  foe: body([fighter('opponent',90),fighter('rival',75)]), match: { title: 'Check', mode:'field' }, time: 1, result: null,
  itemCd: 0, swapCd: 0, dodgeCd: 0, perfect: 0, bestCombo: 3, combo: 0, damage: 7,
};
const commands = [], pauses = [], hints = [];
const loop = { state, command(cmd) {
  commands.push(cmd);
  if (cmd.kind === 'flee') state.result = 'fled';
  return true;
} };
const start = () => bindCombat(root, loop, p => pauses.push(p), t => hints.push(t));
let count = 0;
function fire(target, type, props = {}) {
  ++count;
  const event = Object.assign(new Event(type, { cancelable: true }), props);
  target.dispatchEvent(event);
  return event;
}
const key = (code, more = {}) => fire(window, 'keydown', { code, key: code, ...more });
const up = (code, more = {}) => fire(window, 'keyup', { code, key: code, ...more });
const point = (id, x, y, extras) => ({ pointerId: id, pointerType: 'touch', button: 0, buttons: 1, clientX: x, clientY: y, ...extras });
function press(button, id, x = 0, y = 0, extras = {}) {
  root.button = typeof button === 'string' ? { dataset: { action: button } } : button;
  fire(root, 'pointerdown', point(id, x, y, extras));
}
const last = () => commands.at(-1);
const still = () => assert.deepEqual(last(), { kind: 'move', x: 0, z: 0 });
const expectNone = fn => {
  const n = commands.length;
  fn();
  assert.equal(commands.length, n);
};
let input = start();
let bubbles = 0;
const world = () => bubbles++;
window.addEventListener('keydown', world);
key('KeyW');
assert.deepEqual(last(), { kind: 'move', x: 0, z: -1 });
key('KeyD');
assert.ok(Math.abs(Math.hypot(last().x,last().z) - 1) < 1e-12);
up('KeyW', { ctrlKey: true }); up('KeyD');
still();
assert.equal(bubbles, 0);
for (const modifier of ['metaKey','ctrlKey','altKey']) assert.equal(key('KeyR',{ [modifier]: true }).defaultPrevented, false);
assert.equal(key('F11').defaultPrevented, false);
assert.equal(bubbles, 4);
window.removeEventListener('keydown', world);
key('KeyJ');
assert.deepEqual(last(), { kind: 'skill', index: 0 });
state.player.recovery = .2;
expectNone(() => input.tick());
state.player.recovery = 0;
press(attack, 1);
up('KeyJ');
const before = commands.length;
input.tick();
assert.equal(commands.length, before + 1);
fire(window, 'pointercancel', point(1));
expectNone(() => input.tick());
for (let i = 1; i <= 7; ++i) {
  const index = {kind:'skill',index:i}, n = commands.length;
  for (const prefix of ['Digit','Numpad']) {
    key(prefix+i); key(prefix+i,{repeat:true}); up(prefix+i);
  }
  const target = {dataset:{action:'skill',index:String(i)}};
  press(target,70+i);
  fire(window,'pointerup',point(70+i));
  assert.deepEqual(commands.slice(n),[index,index,index]);
  state.player.team[0].cooldowns[i]=.5;
  expectNone(() => { key('Digit'+i); up('Digit'+i); press(target,70+i); });
  state.player.team[0].cooldowns[i]=0;
}
state.player.team[0].skills = moves.slice(0,6);
expectNone(() => {key('Digit6');up('Digit6');key('Numpad7');up('Numpad7');});
state.player.team[0].skills = moves;
expectNone(() => {key('Digit8');up('Digit8');});
key('Space'); up('Space');
assert.equal(last().kind, 'dodge');
key('KeyQ'); up('KeyQ');
assert.deepEqual(last(), { kind: 'swap', index: 2 });
press({ dataset: { action: 'partner', index: '3' } }, 7);
assert.deepEqual(last(), { kind: 'swap', index: 3 });
state.match.rule = { flags: { noItems: true, noSwitch: true } };
expectNone(() => { key('KeyQ'); up('KeyQ'); press('bag', 7); press('swap', 9); });
state.match.rule = undefined;
state.match.noItems = true;
key('KeyR'); up('KeyR');
state.match.noItems = false;
state.match.mode = 'pvp';
press('bag', 7);
state.match.mode = 'field';
state.player.cast = { move:moves[0] };
press('bag', 7);
state.player.cast = null;
assert.deepEqual(pauses, []);
assert.deepEqual(vibrations, []);
prefs.updateWorldPreferences({haptics:true});
press(attack, 8);
input.tick(); input.tick();
assert.deepEqual(vibrations,[8]);
fire(window,'pointerup',point(8));
press('dodge',9);
assert.deepEqual(vibrations,[8,16]);
const accept = loop.command;
loop.command = () => false;
press('dodge',10);
loop.command = accept;
assert.deepEqual(vibrations,[8,16]);
prefs.updateWorldPreferences({haptics:false});
press(stick,2,100,50);
assert.deepEqual(last(),{kind:'move',x:1,z:0});
press(stick,3,0,50);
assert.deepEqual(last(),{kind:'move',x:1,z:0});
press(attack,4);
press('dodge',5);
assert.equal(last().kind,'dodge');
for (let i = 0; i < 60; i++) fire(window,'pointermove',point(2,50,0));
assert.equal(stick.reads,1);
assert.deepEqual(last(),{kind:'move',x:0,z:-1});
fire(window,'pointerup',point(4));
stick.captures.delete(2);
fire(window,'lostpointercapture',point(2));
still();
expectNone(() => input.tick());
stick.reject = attack.reject = true;
expectNone(() => press(stick,6,0,0));
press(attack,7);
expectNone(() => input.tick());
stick.reject = attack.reject = false;
press(null,11,0,0,{pointerType:'mouse'});
assert.deepEqual(last(),{kind:'skill',index:0});
fire(window,'pointermove',point(11,20,20,{pointerType:'mouse',button:2,buttons:3}));
assert.equal(last().kind,'dodge');
fire(window,'pointermove',point(11,20,20,{pointerType:'mouse',buttons:0}));
expectNone(() => input.tick());
// No up, cancel, lostpointercapture or lifecycle reset: some embedded
// browsers drop a capture silently. The other fingers must remain live.
press(stick,61,100,50);
press(attack,62);
stick.captures.clear();
attack.captures.clear();
const lost = commands.length;
for (let i=0;i<60;i++) input.tick();
const afterLoss = commands.slice(lost);
const phantom = afterLoss.filter(c => c.kind === 'skill').length;
assert.equal(phantom,0,'held attack repeated after silent capture loss');
assert.deepEqual(afterLoss,[{kind:'move',x:0,z:0}]);
assert.equal(stick.firstElementChild.style.transform,'');
assert(!('data-held' in attack.attributes));
// A new contact can arrive before even one frame has elapsed.
press(stick,63,100,50);
stick.captures.clear();
press(stick,64,0,50);
assert.deepEqual(last(),{kind:'move',x:-1,z:0});
expectNone(() => fire(window,'pointermove',point(63,100,50)));
fire(window,'pointerup',point(63));
assert.deepEqual(last(),{kind:'move',x:-1,z:0});
fire(window,'pointerup',point(64));
still();
// Keep two attack contacts independent of the stick and of each other.
press(stick,65,50,0);
press(attack,66);
press(attack,67);
attack.captures.delete(66);
const beforeTick = commands.length;
input.tick();
assert.deepEqual(commands.slice(beforeTick),[{kind:'skill',index:0}]);
assert(stick.captures.has(65) && attack.captures.has(67));
fire(window,'pointerup',point(67));
expectNone(() => input.tick());
assert(!('data-held' in attack.attributes));
stick.captures.clear();
fire(window,'pointermove',point(65,100,50));
still();
// Reusing an abandoned pointer id for another action must not steal it.
press(attack,68);
attack.captures.clear();
press(stick,68,100,50);
fire(window,'lostpointercapture',point(68));
expectNone(() => input.tick());
assert.deepEqual(last(),{kind:'move',x:1,z:0});
stick.captures.clear();
press('dodge',69);
assert.deepEqual(commands.slice(-2),[{kind:'move',x:0,z:0},{kind:'dodge'}]);
key('KeyW');
press(stick,70,100,50);
stick.captures.clear();
input.tick();
assert.deepEqual(last(),{kind:'move',x:0,z:-1});
up('KeyW');
still();
press(attack,71);
attack.captures.clear();
attack.revoked = true;
expectNone(() => input.tick());
attack.revoked = false;
key('KeyR');
assert.deepEqual(pauses,['bag']);
input.dispose();
const resets = [[window,'blur'],[window,'pagehide'],[window,'orientationchange'],[portrait,'change'],
  [document,'visibilitychange'],[document,'webglcontextlost']];
Object.setPrototypeOf(document,Target.prototype);
document.matches = selector => selector === '.world__canvas canvas';
document.hidden = true;
for (const [target,event] of resets) {
  input = start();
  const n = pauses.length;
  key('KeyW'); key('KeyJ'); press(stick,12,50,100); press(attack,13);
  fire(target,event);
  assert.equal(pauses.length,n+1);
  assert.equal(pauses.at(-1),'pause');
  still();
  assert.equal(stick.captures.size + attack.captures.size,0);
  expectNone(() => { input.tick(); key('KeyJ',{repeat:true}); });
  input.dispose();
  expectNone(() => { key('KeyA'); fire(target,event); });
}
input = start();
key('Escape');
assert.equal(pauses.length,resets.length+2);
input.dispose();

function flatten(element) {
  if (Array.isArray(element)) return element.flatMap(flatten);
  if (!element?.props) return [];
  if (typeof element.type === 'function') return flatten(element.type(element.props));
  return [element.props, ...flatten(element.props.children)];
}
const textOf = e => Array.isArray(e) ? e.map(textOf).join('') : e?.props ? textOf(e.props.children) :
  typeof e === 'string' || typeof e === 'number' ? String(e) : '';
for (let count=3;count<=7;count++) {
  const equipped = state.player.team[0].skills = moves.slice(0,count+1);
  const layout = flatten(Controls({s:state}));
  const bar = layout.filter(p => p['data-action'] === 'skill');
  assert.equal(bar.length,count);
  const notes = textOf(PauseNotes({s:state}));
  for (let i=1;i<=count;i++) {
    const slot = bar[i-1], move = equipped[i];
    assert.equal(slot['data-index'],i);
    assert.equal(slot['aria-keyshortcuts'],String(i));
    assert.equal(slot['aria-label'],move.name+(move.cost?'，消耗 '+move.cost+' 能量':''));
    assert.equal(slot.children[1].props.children,move.name);
    assert.equal(slot.children[2].props.children,i);
    assert.equal(slot.children[3].props['data-read'],'skill'+i);
    assert(notes.includes(i+'　'+move.name+'　冷却 '+move.cd+' 秒'));
    assert(notes.includes(move.description));
  }
  for (let i=count+1;i<=7;i++) assert(!notes.includes(moves[i].description));
}
const controls = flatten(Controls({s:state}));
assert.equal(controls.filter(p => p['data-action'] === 'skill').length,7);
assert.equal(controls.filter(p => p['data-action'] === 'partner' && !p.disabled).length,2);
const readouts = controls.filter(p => p['data-read']).map(p => {
  const node = new Target();
  node.dataset.read = p['data-read'];
  node.parentElement = new Target();
  return node;
});
root.querySelectorAll = () => readouts;
const get = key => readouts.find(n => n.dataset.read === key);
const draw = bindReadouts(root);
state.foe.cast = { move: moves[0], elapsed: .4 };
state.player.team[0].cooldowns[2] = .45;
state.player.team[0].cooldowns[6] = 2.42;
state.player.team[0].cooldowns[7] = 4.51;
state.player.team[0].energy = 10;
state.perfect = 2;
draw(state);
assert.deepEqual(root.parentElement.dataset, { seconds:'1.00',active:'0',target:'0',activeId:'lead',targetId:'opponent' });
assert.equal(get('warning').style.transform, 'scaleX(0.5)');
assert.equal(get('playerhp').style.transform, 'scaleX(0.5)');
assert.equal(get('skill2').textContent, '0.5');
assert.equal(get('skill6').textContent, '2.5');
assert.equal(get('skill7').textContent, '4.6');
assert.equal(get('skill7').parentElement.attributes['aria-disabled'],'true');
assert.equal(get('skill4').textContent, '蓄能');
assert.match(get('perfect').textContent,/2$/);
state.foe.cast = null;
state.player.team[0].cooldowns.fill(0);
state.time += .15;
state.player.active = 2; state.foe.active = 1;
draw(state);
assert.deepEqual(root.parentElement.dataset, { seconds:'1.15',active:'2',target:'1',activeId:'next',targetId:'rival' });
state.player.active = 0; state.foe.active = 0;
state.time += .15;
draw(state);
assert.equal(get('cast').textContent,'');
assert.equal(get('skill2').textContent,'');
assert.equal(get('skill6').textContent,'');
assert.equal(get('skill7').textContent,'');
assert.equal(get('skill7').parentElement.attributes['aria-disabled'],'false');
let resumed = 0, finished = 0;
const bag = flatten(MedicineCase({loop, resume:() => resumed++}));
assert.equal(bag.filter(p => p['data-item']).length,2);
assert.ok(!bag.some(p => p['data-item'] === 'bell-resonance'));
const action = (nodes,id) => nodes.find(p => p['data-action'] === id);
snapshot.inventory['heal-low'] = 0;
expectNone(() => action(bag,'use').onClick());
snapshot.inventory['heal-low'] = 1;
action(bag,'use').onClick();
assert.deepEqual(last(),{kind:'item',item:{itemId:'heal-low',stock:1,targetId:'lead'}});
assert.equal(resumed,1);
slots.length = 0;
function menu() {
  hook = 0;
  return flatten(ActionHud({loop,paused:true,onFinish:() => finished++}));
}
for (const mode of ['field','wild','gym','trainer','pvp']) {
  state.match.mode = mode;
  for (const outcome of [null,'won','lost','fled']) {
    state.result = outcome;
    for (const paused of [false,true]) {
      hook = 0;
      const {props} = ActionHud({loop,paused});
      assert.equal(props['data-mode'],mode);
      assert.equal(props['data-status'],outcome ?? (paused ? 'paused' : 'live'));
      assert.equal(props['data-active'],0);
      assert.equal(props['data-target'],0);
      assert.equal(props['data-seconds'],state.time.toFixed(2));
    }
  }
}
state.match.mode = 'field';
state.result = null;
action(menu(),'flee').onClick();
assert.equal(state.result,null);
action(menu(),'confirm-flee').onClick();
assert.equal(state.result,'fled');
const result = action(menu(),'finish');
result.onClick(); result.onClick();
assert.equal(finished,1);

// Evaluate the CSS sizing functions directly, including the five reserves
// and every legal hotbar length. This is a geometry model, not a screenshot.
const tokens = new Map();
const rules = new Map();
css.walkDecls(d => {
  assert.ok(!/^(?:backdrop-filter|filter|mask|will-change)$/.test(d.prop),d.prop);
  if (d.prop.startsWith('--')) tokens.set(d.parent.selector + d.prop,d.value);
  rules.set(d.parent.selector+' '+d.prop,d.value);
});
assert.equal(rules.get('.action-hud[data-hand=left] .action-hud__stick right'),'0');
assert.equal(rules.get('.action-hud[data-hand=left] :is(.ah-hand,.ah-skills) flex-direction'),'row-reverse');
assert.equal(rules.get('.action-hud[data-hand=left] :is(.ah-hand,.ah-skills) left'),'0');
assert.equal(rules.get('.action-hud[data-contrast=high] .ah-warning i height'),'6px');
assert.equal(tokens.get('.ah-arena--size'),'calc(var(--base) * var(--scale))');
assert.equal(tokens.get('.ah-skills--skill-width'),'max(52px,var(--size))');
assert.equal(rules.get('.ah-skills max-width'),'calc(100% - var(--stick) - 4px)');
assert.equal(rules.get('.ah-skills flex-wrap'),'wrap-reverse');
assert.equal(rules.get('.ah-skill-row flex'),'none');
assert.equal(rules.get('.action-hud[data-hand=left] .ah-skills flex-direction'),'row');
assert.equal(rules.get('.action-hud[data-hand=left] .ah-skill-row flex-direction'),'row-reverse');
assert.equal(rules.get('.ah-skills button width'),'var(--skill-width)');
assert.equal(rules.get('.ah-skills span white-space'),'normal');
assert.equal(rules.get('.ah-skills button>i:not(:empty) grid-area'),'1/1');
assert.equal(rules.get('.ah-skills span grid-area'),'2/1');
const sizes = [[320,568],[340,700],[359,620],[360,640],[375,667],[390,844],[430,932],
  [390,320],[480,320],[510,320],[539,431],[539,481],[540,720],[560,760],[580,768],[600,800],
  [568,320],[568,320,47],[667,375],[740,360],[844,390],[915,412],[932,430],[932,430,59],
  [1024,768],[1280,720],[1366,768],[1920,1080]];
let boxes = 0, minimum = Infinity, narrowest = Infinity, layouts = 0, twoRows = 0;
assert.deepEqual(prefs.BUTTON_SCALES,[1,1.1,1.2]);
for (const hand of ['left','right']) for (const scale of prefs.BUTTON_SCALES) for (const [w,h,safe] of sizes) {
  const high = hand === 'left';
  prefs.updateWorldPreferences({battleHand:hand,buttonScale:scale,battleContrast:high});
  hook = 0;
  const {props} = ActionHud({loop,paused:false});
  assert.equal(props['data-hand'],hand);
  assert.equal(props['data-scale'],scale);
  assert.equal(props['data-contrast'],high?'high':'normal');
  const compact = (w <= 539 && h >= 481) || w <= 389;
  const unit = key => {
    const scaled = '.action-hud[data-scale="'+scale+'"]';
    const str = (w <= 359 && tokens.get(scaled+' .ah-arena--'+key)) ||
      (compact && tokens.get('.action-hud .ah-arena--'+key)) ||
      tokens.get(scaled+'--'+key) || tokens.get('dialog.action-hud--'+key);
    if (key === 'scale') return Number(str);
    if (str.endsWith('px')) return parseFloat(str);
    const [,lo,grow,unit,hi] = str.match(/^clamp\(([\d.]+)px,([\d.]+)(vw|vmin),([\d.]+)px\)$/);
    return Math.min(+hi, Math.max(+lo, +grow * (unit === 'vw' ? w : Math.min(w,h)) / 100));
  };
  assert.equal(unit('scale'),scale);
  const pad = unit('inset'), cap = unit('cap'), g = unit('gap'), k = unit('base') * unit('scale'), stickSize = unit('stick');
  const notch = safe ?? (h <= 430 && w >= 667 ? 47 : 0);
  const width = w - 2 * (notch || pad);
  const height = h - pad - (notch ? 21 : pad);
  for (let count=3;count<=7;count++) {
  layouts++;
  const targets = [];
  function rect(name,x,y,a,b) {
    if (hand === 'left' && !name.startsWith('partner') && name !== 'pause') x = width-x-a;
    assert.ok(x >= -.001 && y >= -.001 && x+a <= width+.001 && y+b <= height+.001,w+' / '+name);
    for (const t of targets) assert.ok(x+a <= t.x+.001 || y+b <= t.y+.001 || t.r <= x+.001 || t.b <= y+.001,
      w+' / '+name+' and '+t.name);
    targets.push({name,x,y,r:x+a,b:y+b});
    minimum = Math.min(a,b,minimum);
    boxes++;
  }
  rect('pause',(width-cap)/2,0,cap,cap);
  const reserve = Math.max(44,Math.min(56,.09*Math.min(w,h)));
  for (let i=0;i<5;i++) rect('partner'+i,i*(reserve+4),cap+(compact?68:26),reserve,reserve);
  const slot = Math.max(52,k), font = Math.min(14,(slot-8)/4);
  assert.ok(slot>44 && Math.ceil(font)*4<=slot-4 && 2*1.08*font+12<=k-6,'full skill names');
  const rowWidth = n => n*slot+(n-1)*g;
  const split = compact ? count>5 : rowWidth(count)>width-stickSize-4;
  if (split) twoRows++;
  const lift = compact && split ? g+k : 0;
  rect('stick',0,height-stickSize-(compact?k+10+lift:0),stickSize,stickSize);
  for (let i=0;i<count;i++) {
    const extra = i>=3;
    const row = split ? (extra?count-3:3) : count;
    const right = compact ? (width+rowWidth(row))/2 : width;
    const offset = extra ? i-3 : i+(split?0:count-3);
    const y = height-k-(compact?0:g+k)-(extra&&split?g+k:0);
    rect('skill'+(i+1),right-rowWidth(row)+offset*(slot+g),y,slot,k);
  }
  const hit = compact?k:2*k+g;
  rect('attack',width-hit,height-k-(compact?k+16+lift:0),hit,k);
  for (let i=0;i<3;i++) rect('other'+i,width-hit-(i+1)*(k+g),height-k-(compact?k+16+lift:0),k,k);
  const spells = split ? rowWidth(Math.max(3,count-3)) : rowWidth(count);
  const gap = width-stickSize-Math.max(hit+3*(k+g),compact?0:spells);
  assert.ok(gap>=3.99,'stick / keys gap '+gap+' at '+w+'x'+h);
  narrowest = Math.min(narrowest,gap);
  }
}
assert.ok(minimum>=44);
console.log(JSON.stringify({status:'PASS',events:count,resets:resets.length,views:sizes.length,boxes,minimum,
  narrowest:+narrowest.toFixed(2),layouts,twoRows,slots:7,vibrations,
  reads:stick.reads,readouts:readouts.length,phantom,reverseRelease:true,inventory:true,flee:true,settlements:finished}));

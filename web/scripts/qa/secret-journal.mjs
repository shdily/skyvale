// From web: node --single-threaded --v8-pool-size=1 scripts/qa/secret-journal.mjs
// Exercise actual JSX, hooks and site data with an in-memory dialog. No renderer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { values } = parseArgs({ options: { sites: { type: 'string' } } });
const world = new URL('../../src/world/', import.meta.url);
const read = path => readFileSync(new URL(path, world), 'utf8');

class Element {
  constructor(props = {}) { Object.assign(this, props); this.isConnected = true; }
  focus() { doc.activeElement = this; }
  scrollIntoView() {}
  getClientRects() { return this.hidden ? [] : [this]; }
}
const opener = new Element(), doc = { activeElement: opener, body: {} };
const dialog = new Element();
let opened = 0, closed = 0, dismissed = 0;
let tree = [], slots = [], slot = 0, effects = [], ids = 0;
dialog.showModal = () => { opened++; dialog.focus(); };
dialog.close = () => { closed++; doc.activeElement = doc.body; };
dialog.querySelectorAll = () => tree.filter(n => (n.tag === 'button' && !n.disabled) || n.tag === 'select');
dialog.getBoundingClientRect = () => ({ left: 10, right: 890, top: 10, bottom: 615 });

const hooks = {
  useId() { return 'sj-test-' + ids++; },
  useRef(initial) { return slots[slot++] ??= { current: initial }; },
  useState(initial) {
    const index = slot++;
    if (!(index in slots)) slots[index] = initial;
    return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
  },
  useLayoutEffect(effect, dependencies) {
    const index = slot++;
    const old = slots[index];
    if (!old || dependencies.some((value, i) => old.dependencies[i] !== value)) {
      effects.push(() => {
        old?.cleanup?.();
        slots[index] = { dependencies, cleanup: effect() };
      });
    }
  },
};
function load(fileName, imports = {}, source = read(fileName)) {
  const { outputText } = ts.transpileModule(source, {
    fileName, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('require', 'exports', 'HTMLElement', 'document', outputText)(id => {
    assert(Object.hasOwn(imports, id), 'Unexpected import ' + id);
    return imports[id];
  }, exports, Element, doc);
  return exports;
}

const sites = load('graph/secretSites.ts', {}, values.sites ? readFileSync(values.sites, 'utf8') : undefined);
const regions = load('rpg/treasureSites.ts');
const { SecretJournal } = load('ui/SecretJournal.tsx', {
  react: hooks, 'react/jsx-runtime': require('react/jsx-runtime'),
  'react-dom': { createPortal: (node, container) => { assert.equal(container, doc.body); return node; } },
  '../graph/secretSites': sites, '../rpg/treasureSites': regions, './secret-journal.css': {},
});
const list = sites.SECRET_SITES;
assert.equal(list.length, 48);
assert.equal(new Set(list.map(s => s.region + '/' + s.kind)).size, 48);
const known = list.map(s => s.id);
assert.equal(new Set(known).size, 48);
const origin = { x: -60, y: 18, z: -8 };
const picked = [];
const props = { origin, found: ['obsolete'], onClose() { dismissed++; }, onTrack(site) { picked.push(site); } };

function walk(x) {
  if (Array.isArray(x)) return x.map(walk).join('');
  if (x == null || typeof x !== 'object') return typeof x === 'boolean' ? '' : String(x ?? '');
  if (typeof x.type === 'function') return walk(x.type(x.props));
  const node = x.type === 'dialog' ? dialog : new Element();
  Object.assign(node, { tag: x.type, tabIndex: 0 }, x.props);
  const childrenAt = tree.length;
  node.text = walk(x.props.children);
  if (node.className === 'sj-seal') node.paths = tree.slice(childrenAt).filter(child => child.tag === 'path').map(child => child.d);
  tree.push(node);
  const ref = Object.getOwnPropertyDescriptor(x.props, 'ref')?.value ?? Object.getOwnPropertyDescriptor(x, 'ref')?.value;
  if (ref) ref.current = node;
  return node.text;
}
function render() {
  slot = ids = 0;
  tree = []; effects = [];
  walk(SecretJournal(props));
  effects.forEach(effect => effect());
}
const byClass = cls => tree.filter(n => n.className === cls);
function one(where) {
  const rows = tree.filter(where);
  assert.equal(rows.length, 1, String(where));
  return rows[0];
}
const active = () => one(n => n.className === 'sj-stamp' && n['aria-pressed']);
const select = (label, value) => {
  const element = one(n => n.tag === 'select' && n['aria-label'] === label);
  assert(tree.some(n => n.tag === 'option' && n.value === value));
  element.onChange({ target: { value } });
  render();
};
function press(label) {
  const button = one(n => n.tag === 'button' && (n['aria-label'] ?? n.text) === label);
  assert.ok(!button.disabled);
  button.onClick();
  render();
}
function key(key, target = active(), shiftKey = false) {
  const event = { key, target, currentTarget: dialog, shiftKey,
    preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
  dialog.onKeyDown(event);
  assert(event.stopped && event.prevented, key);
  if (key !== 'Tab') render();
}
const distance = site => Math.hypot(site.x-origin.x, site.z-origin.z, (site.y ?? origin.y)-origin.y);
const sorted = [...list].sort((a,b) => distance(a)-distance(b));
const note = () => one(n => n.className === 'sj-copy').text;

render();
assert.equal(opened, 1);
assert.equal(doc.activeElement, active());
assert(note().includes(sorted[0].hint));
assert.equal(byClass('sj-stamp').length, 6);
assert.equal(byClass('sj-shadow').length, 7);
assert(!list.some(site => dialog.text.includes(site.name)));
assert.equal(byClass('sj-badge').length, 0);
key('ArrowDown');
assert(note().includes(sorted[3].hint));
assert.equal(doc.activeElement, active());
key('ArrowRight');
assert(note().includes(sorted[4].hint));
key('PageDown');
assert(note().includes(sorted[10].hint));
key('End');
assert(note().includes(sorted.at(-1).hint));
key('Home');
press('下一页');
assert(note().includes(sorted[6].hint));
press('上一页');
assert(note().includes(sorted[0].hint));
press('从近到远');
assert(note().includes(sorted.at(-1).hint));
press('从远到近');
const focusable = dialog.querySelectorAll().filter(n => n.tabIndex >= 0);
key('Tab', focusable[0], true);
assert.equal(doc.activeElement, focusable.at(-1));
key('Tab', focusable.at(-1));
assert.equal(doc.activeElement, focusable[0]);

// Region badges count only in-catalogue IDs. Earning every motif of one
// region, or the same motif in all eight regions, earns exactly one badge.
for (const set of [list.filter(s => s.region === 'harbor'), list.filter(s => s.kind === 'pond')]) {
  props.found = [...set.map(s => s.id), 'obsolete', set[0].id];
  render();
  assert.equal(byClass('sj-badge').length, 1);
  assert.match(byClass('sj-tally')[0].text, new RegExp('^' + set.length + ' / 48'));
}

const silhouettes = new Set(), pictures = new Set();
for (const earned of [false, true]) {
  props.found = earned ? known : [];
  for (const site of list) {
    select('地区', site.region);
    select('主题', site.kind);
    assert.equal(byClass('sj-stamp').length, 1);
    assert.equal(active()['data-earned'], earned);
    assert(note().includes(site.hint));
    assert(note().includes(Math.round(distance(site)) + ' 米'));
    assert.equal(note().includes(site.name), earned);
    assert.equal(active()['aria-label'].includes(site.name), earned);
    assert.equal(byClass('sj-badge').length, earned ? 14 : 0);
    if (earned) {
      assert.equal(byClass('sj-shadow').length, 0);
      const [tile, page] = byClass('sj-seal');
      assert.ok(tile.paths.length >= 8);
      assert.deepEqual(tile.paths, page.paths);
      pictures.add(tile.paths.join());
    } else {
      assert.equal(byClass('sj-shadow').length, 2);
      silhouettes.add(byClass('sj-shadow')[0].d);
    }
    press(earned ? '再去一次' : '追踪线索');
    assert.equal(picked.at(-1), site);
  }
}
assert.equal(picked.length, 96);
assert.equal(silhouettes.size, 6);
assert.equal(pictures.size, 6);
assert.equal(dismissed, 0);
press('未发现');
assert.equal(byClass('sj-track').length, 0);
press('查看全部奇遇');
assert.equal(byClass('sj-stamp').length, 6);
key('Escape');
assert.equal(dismissed, 1);
dialog.onClick({ currentTarget: dialog, target: dialog, clientX: 100, clientY: 100 });
assert.equal(dismissed, 1);
dialog.onClick({ currentTarget: dialog, target: dialog, clientX: 0, clientY: 0 });
assert.equal(dismissed, 2);
dialog.onCancel({ preventDefault() {} });
press('关闭奇遇集章册');
assert.equal(dismissed, 4);
for (const item of slots) item?.cleanup?.();
assert.equal(opened, 1);
assert.equal(closed, 1);
assert.equal(doc.activeElement, opener);
const css = read('ui/secret-journal.css');
for (const token of ['min-height:44px', 'orientation:portrait', 'max-height:350px', 'prefers-reduced-motion', 'focus-visible']) {
  assert(css.includes(token), token);
}
console.log(JSON.stringify({ result: 'PASS', sites: known.length, routes: picked.length,
  silhouettes: silhouettes.size, pictures: pictures.size, badges: 14, focusRestored: true }));

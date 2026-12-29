// From web/: node --single-threaded scripts/qa/adventure-entry.mjs
// Exercise the HTML prepaint, persisted settings, router and App's actual
// element selection in memory. Nothing mounts the renderer or writes a file.
// pure-adventure-mode.mjs separately checks the production network trace.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const html = read('index.html');
const shell = new Function('location', 'document', 'window', 'localStorage', 'sessionStorage', 'matchMedia',
  html.match(/<script>([\s\S]*?)<\/script>/)[1]);
const entries = ['settings.ts', 'router.ts', 'toast.ts', 'brand.ts', 'ModeChoice.tsx', 'App.tsx'];
const factories = new Map(entries.map(file => {
  const { outputText } = ts.transpileModule(read('src/app/' + file), {
    fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
    },
  });
  return [file.split('.')[0], new Function('exports', 'require', 'window', 'document', 'localStorage', outputText)];
}));
const key = 'mtlab.settings';
const record = (state, version = 1) => JSON.stringify({ state, version });
const defaults = { gameMode: 'adventure', mode: 'simple', theme: undefined, motion: 'system', uiEffects: 'auto' };
const validKeys = Object.keys(defaults);
const routes = [
  ['', 'home'], ['#/', 'home'], ['#/?from=old', 'home'], ['#?campaign=1', 'home'],
  ['#/world', 'adventure'], ['#/world/', 'adventure'], ['#/world/?node=x&trial=t', 'adventure'],
  ['#/start', 'choice'], ['#/start/', 'choice'], ['#/start?guide=0', 'choice'],
  ['#/world/old', 'missing'], ['#/World', 'missing'], ['#/bad', 'missing'], ['#/chapter/', 'missing'],
  ['#/start?guide=1', 'start'], ['#/chapter/1.2', 'chapter'], ['#/atlas/3.2', 'atlas'],
  ['#/first', 'first'], ['#/pipeline', 'pipeline'], ['#/code?file=main', 'code'],
  ['#exp=legacy', 'lab'], ['#/lab?tab=x', 'lab'],
];
let runs = 0;
function session(raw, error) {
  const events = [], study = [];
  const storage = {
    getItem(name) {
      assert.equal(name, key);
      if (error === 'denied') throw Error('Storage disabled');
      return raw ?? null;
    },
    setItem(name, value) {
      assert.equal(name, key);
      if (error) throw Error(error);
      raw = value;
      events.push('save:' + JSON.parse(value).state.gameMode);
    },
  };
  let hash = '';
  const location = {
    get hash() { return hash; },
    set hash(value) { hash = value; events.push('route:' + value); },
  };
  const matchMedia = query => ({ matches: query.includes('color-scheme: light'), addEventListener() {} });
  const window = { location, addEventListener() {}, setTimeout() {}, matchMedia };
  const document = {
    documentElement: { style: { setProperty() {} }, removeAttribute() {} },
    head: { appendChild() {} }, createElement: () => ({}), addEventListener() {},
    querySelector: () => viewport,
  };
  const viewport = { content: '' };
  const hooks = {
    ...require('react'),
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    useEffect() {}, useLayoutEffect: effect => { effect(); },
    lazy: load => Object.assign(function DeferredRoute() {}, { load }),
  };
  const modules = new Map([
    ['react', hooks], ['react/jsx-runtime', require('react/jsx-runtime')],
    ['zustand', require('zustand')], ['zustand/middleware', require('zustand/middleware')],
    ['@/app/useReducedMotion', { useReducedMotion: () => false }],
    ['@/world/ui/fullscreenPlay', { requestWorldFullscreen() {} }],
    ['@/world/ui/ScenePassage', { PagePassage: 'div' }], ['@/ui/components', { Toaster: 'div' }],
    ...['./mode-choice.css', '@/world/render/terrainAtlas', '@/world/render/terrainAtlasUrl',
      '@/world/nodes/assetRegistry'].map(name => [name, {}]),
  ]);
  function load(specifier) {
    if (specifier === './StudyRoutes') { study.push(specifier); return {}; }
    if (modules.has(specifier)) return modules.get(specifier);
    const name = specifier.replace(/^(@\/app\/|\.\/)/, '');
    assert.ok(factories.has(name), 'Unexpected startup dependency ' + specifier);
    if (!modules.has(name)) {
      const exports = {};
      modules.set(name, exports);
      factories.get(name)(exports, load, window, document, storage);
    }
    return modules.get(name);
  }
  const settings = load('./settings');
  const store = settings.useSettings;
  settings.useSettings = Object.assign(select => select(store.getState()), store);
  const { App } = load('./App');
  const { parseHash } = load('./router');
  const { ModeButton } = load('./ModeChoice');
  const { useToasts } = load('./toast');
  assert.deepEqual(study, [], 'Study code imported eagerly');
  async function check(fragment, expected, fresh = true) {
    hash = fragment;
    const count = events.length;
    const initialStudy = study.length;
    const palette = () => {
      const { surface, theme } = document.documentElement.dataset;
      return { surface, theme, viewport: viewport.content };
    };
    let before;
    if (fresh) {
      document.documentElement.dataset = {};
      viewport.content = 'width=device-width, initial-scale=1.0';
      shell(location, document, window, storage, { getItem() {}, setItem() {} }, matchMedia);
      before = palette();
      assert.equal(document.documentElement.dataset.motion === 'reduced', store.getState().motion === 'reduced');
    }
    const component = App().props.children[0].props.children;
    const after = palette();
    if (fresh) assert.deepEqual(before, after, 'Prepaint/app mismatch at ' + fragment);
    assert.equal(after.surface, expected === 'adventure' ? 'game' : 'web');
    assert.equal(after.theme, settings.resolveTheme(store.getState().theme ??
      (expected === 'adventure' ? 'dark' : 'light')));
    assert.equal(after.viewport.includes('viewport-fit=cover'), expected === 'adventure');
    if (expected === 'adventure') {
      assert.equal(component.type.name, 'WorldRoute');
    } else if (expected === 'missing' || expected === 'choice') {
      const markup = renderToStaticMarkup(component);
      if (expected === 'missing') {
        assert.match(markup, /404/);
        assert.match(markup, /href="#\/world"/);
        assert.match(markup, /href="#\/start"/);
        assert.doesNotMatch(markup, /学习|知识|训练|实验|课程|MNIST|TensorFlow|#\/(?:atlas|lab|chapter)/i);
      } else {
        for (const mode of ['adventure', 'study']) assert.ok(markup.includes('data-mode="' + mode + '"'));
      }
    } else {
      assert.equal(component.props.route.name, expected, fragment);
      await component.type.load();
      assert.equal(study.length, initialStudy + 1, 'Missing positive study control');
    }
    if (['adventure', 'missing', 'choice'].includes(expected)) {
      assert.equal(study.length, initialStudy, 'Unexpected study request at ' + fragment);
    }
    assert.equal(events.length, count, 'Visiting a deep link rewrote the preference');
    runs++;
  }
  return { check, parseHash, events, state: store.getState, saved: () => raw, toasts: useToasts.getState,
    choose: mode => ModeButton({ mode }).props.onClick(), hash: () => hash };
}

const old = { mode: 'expert', theme: 'dark', motion: 'reduced', uiEffects: 'solid' };
const history = record(old);
const studyUser = { ...old, gameMode: 'study', theme: 'system' };
const broken = record({ gameMode: 'unknown', mode: 1, theme: 'bad', motion: [], uiEffects: null,
  setGameMode: true, setMode: {}, toggleMode: 1, setMotion: [], cycleTheme: 0,
  setTheme: 'missing', setUiEffects: false, foreign: 'discard' });
const profiles = [
  [undefined], [history, old], [record(studyUser), studyUser], [record({ theme: 'light' }), { theme: 'light' }],
  [JSON.stringify({ state: studyUser }), studyUser], [broken], ['bad json'], ['null'], [record([])],
  [record(studyUser, 0)], [record(studyUser, 999)], [record(studyUser, '1')],
];
for (const [value, overrides] of profiles) {
  const app = session(value);
  const state = app.state();
  assert.deepEqual(Object.fromEntries(validKeys.map(k => [k, state[k]])), { ...defaults, ...overrides });
  for (const fn of ['setGameMode', 'setMode', 'toggleMode', 'setMotion', 'cycleTheme', 'setTheme', 'setUiEffects']) {
    assert.equal(typeof state[fn], 'function');
  }
  assert.ok(!Object.hasOwn(state, 'foreign'));
  for (const [hash, kind] of routes) {
    const explicit = ['choice','missing','adventure'].includes(kind);
    await app.check(hash, explicit || state.gameMode === 'study' ? kind : kind === 'start' ? 'choice' : 'adventure');
  }
  assert.equal(app.saved(), value);
  assert.deepEqual(app.events, []);
}
const oldUser = session(history);
const link = '#/world/?node=2.1&weather=snow&trial=wind&sanctuary=cave%3Fx%3D1';
assert.deepEqual(oldUser.parseHash(link),
  { name: 'world', node: '2.1', weather: 'snow', trial: 'wind', sanctuary: 'cave?x=1' });
assert.deepEqual(oldUser.parseHash('#exp=abc'), { name: 'lab', tab: 'transparent' });
assert.deepEqual(oldUser.parseHash('#/code?file=src?a=b'), { name: 'code', file: 'src?a=b' });
await oldUser.check('#/start', 'choice');
oldUser.choose('study');
assert.deepEqual(oldUser.events, ['save:study', 'route:#/']);
assert.deepEqual(JSON.parse(oldUser.saved()), { version: 1, state: { ...old, gameMode: 'study' } });
const reader = session(oldUser.saved());
await reader.check('', 'home');
await reader.check(link, 'adventure');
await reader.check('#/', 'home');
reader.choose('adventure');
assert.deepEqual(reader.events, ['save:adventure', 'route:#/world']);
const resumed = session(reader.saved());
await resumed.check('', 'adventure');
assert.equal(resumed.state().mode, 'expert');
const repaired = session(broken);
repaired.choose('study');
assert.equal(repaired.hash(), '#/');
assert.deepEqual(Object.keys(JSON.parse(repaired.saved()).state).sort(), validKeys.filter(k => k !== 'theme').sort());
for (const error of ['quota', 'denied']) {
  const profile = session(history, error);
  await profile.check('#/world', 'adventure');
  profile.choose('study');
  assert.equal(profile.hash(), '#/');
  assert.equal(profile.state().gameMode, 'study');
  await profile.check(profile.hash(), 'home', false);
  profile.choose('adventure');
  assert.equal(profile.hash(), '#/world');
  assert.equal(profile.state().gameMode, 'adventure');
  await profile.check(profile.hash(), 'adventure', false);
  assert.equal(profile.saved(), history);
  assert.equal(profile.toasts().items.at(-1)?.tone, 'warning');
}
console.log('PASS adventure-entry', { profiles: profiles.length, routeChecks: runs, storageFailures: 2 });

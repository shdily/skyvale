// From web/: node --single-threaded scripts/qa/adventure-entry.mjs [--root <web>]
// Exercise the HTML prepaint, persisted settings, router and App's actual
// element selection in memory. Nothing mounts the renderer or writes a file.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { values } = parseArgs({ options: { root: { type: 'string' } } });
const root = resolve(values.root ?? fileURLToPath(new URL('../../', import.meta.url)));
const read = file => readFileSync(resolve(root, file), 'utf8');
const html = read('index.html');
const initialTag = html.match(/<html\b[^>]*>/i)?.[0] ?? '';
const initial = Object.fromEntries([...initialTag.matchAll(/\bdata-([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
const viewportMeta = html.match(/<meta\b[^>]*name="viewport"[^>]*>/i)?.[0] ?? '';
const initialViewport = viewportMeta.match(/\bcontent="([^"]*)"/)?.[1] ?? '';
assert.equal(initial.surface, 'game', 'Game styling must be present before any script executes');
assert.equal(initial.theme, 'dark');
assert.ok(initialViewport.includes('viewport-fit=cover'));
const shell = new Function('location', 'document', 'window', 'localStorage', 'sessionStorage', 'matchMedia',
  html.match(/<script>([\s\S]*?)<\/script>/)[1]);
const entries = ['settings.ts', 'router.ts', 'toast.ts', 'brand.ts', 'App.tsx'];
const factories = new Map(entries.map(file => {
  const { outputText, diagnostics } = ts.transpileModule(read('src/app/' + file), {
    fileName: file, reportDiagnostics: true, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
    },
  });
  assert.deepEqual(diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, ' ')), [], file);
  return [file.split('.')[0], new Function('exports', 'require', 'window', 'document', 'localStorage', outputText)];
}));
const key = 'mtlab.settings';
const record = (state, version = 1) => JSON.stringify({ state, version });
const defaults = { gameMode: 'adventure', mode: 'simple', theme: undefined, motion: 'system', uiEffects: 'auto' };
const validKeys = Object.keys(defaults);
// These fragments include every original destination, stale experiment URLs,
// unknown routes, and attempted injections of game state through old paths.
const aliases = [
  '', '#/', '#/?from=old', '#?campaign=1',
  '#/start', '#/start/', '#/start?guide=0', '#/start?guide=1',
  '#/world/old', '#/World', '#/bad', '#/chapter/',
  '#/chapter/1.2', '#/atlas/3.2', '#/atlas/training-loop?from=lab', '#/atlas',
  '#/first', '#/pipeline', '#/code?file=main', '#/code?file=src?a=b',
  '#exp=legacy', '#exp=abc', '#/lab?tab=x',
  '#/start?node=3.9&weather=snow&trial=wind&sanctuary=cave',
  '#/chapter/3.9?node=3.9', '#/world/old?trial=wind', '#/?weather=rain',
  '#exp=abc?node=2.1', '#/atlas/3.2?sanctuary=mirror-illusion',
  '#/study?node=2.1', '#/worldish?weather=rain', '#/World?trial=t', '#/world%2F?node=1.2',
];
const link = '#/world/?node=2.1&weather=snow&trial=wind&sanctuary=cave%3Fx%3D1';
const routes = [...aliases, '#/world', '#/world/', '#/world/?node=x&trial=t', '#/world?node=1.4&mode=study', link];
const worldLink = { name: 'world', node: '2.1', weather: 'snow', trial: 'wind', sanctuary: 'cave?x=1' };
const archived = /ModeChoice|StudyRoutes|studyActions|studyProgress|(?:chapter|atlas|learning|lab)\//i;
for (const file of ['App.tsx', 'router.ts', 'settings.ts']) {
  const imports = ts.preProcessFile(read('src/app/' + file), true, true).importedFiles;
  assert.deepEqual(imports.map(x => x.fileName).filter(x => archived.test(x)), [], file + ' pulls in a reader surface');
}
let runs = 0;
let openingChecks = 0;
function session(raw, error) {
  const events = [];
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
  };
  const modules = new Map([
    ['react', hooks], ['react/jsx-runtime', require('react/jsx-runtime')],
    ['zustand', require('zustand')], ['zustand/middleware', require('zustand/middleware')],
    ['@/app/useReducedMotion', { useReducedMotion: () => false }],
    ['@/world/ui/fullscreenPlay', { requestWorldFullscreen() {} }],
    ['@/world/ui/ScenePassage', { ScenePassage: props => {
      assert.equal(props.opening, true);
      assert.equal(props.revealed, false);
      assert.equal(props.progress, 22, 'Opening lost terrain load progress');
      return hooks.createElement('div', { id: 'passage' });
    } }],
    ['@/ui/components', { Toaster: function Toaster() {} }],
    ['@/world/render/terrainAtlas', { terrainProgress: () => 22 }],
    ...['./journey-error.css', '@/world/render/terrainAtlasUrl',
      '@/world/nodes/assetRegistry'].map(name => [name, {}]),
  ]);
  function load(specifier) {
    assert.ok(!archived.test(specifier), 'Archived surface loaded at startup: ' + specifier);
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
  const { parseHash, entryForRoute, useRoute } = load('./router');
  const { useToasts } = load('./toast');
  function check(fragment, fresh = true) {
    hash = fragment;
    const count = events.length;
    const palette = () => {
      const { surface, theme } = document.documentElement.dataset;
      return { surface, theme, viewport: viewport.content };
    };
    let before;
    if (fresh) {
      document.documentElement.dataset = { ...initial };
      viewport.content = initialViewport;
      shell(location, document, window, storage, { getItem() {}, setItem() {} }, matchMedia);
      before = palette();
      assert.equal(document.documentElement.dataset.motion === 'reduced', store.getState().motion === 'reduced');
    }
    const parsed = parseHash(fragment);
    assert.deepEqual(useRoute(), parsed, fragment);
    assert.equal(useRoute(), useRoute(), 'unstable route snapshot for ' + fragment);
    assert.equal(parsed.name, 'world', fragment);
    if (aliases.includes(fragment)) assert.deepEqual(parsed, { name: 'world' }, fragment);
    if (fragment === link) assert.deepEqual(parsed, worldLink);
    if (fragment === '#/world?node=1.4&mode=study') {
      assert.equal(parsed.node, '1.4');
      assert.equal(Object.hasOwn(parsed, 'mode'), false);
    }
    if (fragment === '#/world/?node=x&trial=t') {
      assert.equal(parsed.node, 'x');
      assert.equal(parsed.trial, 't');
    }
    for (const preferred of ['adventure', 'study']) {
      assert.equal(entryForRoute(parsed, preferred), 'adventure', fragment);
    }
    const mounted = [];
    function visit(element) {
      if (Array.isArray(element)) return element.forEach(visit);
      if (!hooks.isValidElement(element)) return;
      if (element.type === hooks.Fragment || element.type === hooks.Suspense) {
        return visit(element.props.children);
      }
      if (element.type !== modules.get('@/ui/components').Toaster) mounted.push(element);
    }
    visit(App());
    assert.deepEqual(mounted.map(child => child.type.name ?? child.type), ['WorldRoute'], fragment);
    if (fragment === '#/start' || fragment === '#/world' || fragment === '#/chapter/1.2') {
      // Render the actual opening route without running effects or mounting WebGL.
      const passage = renderToStaticMarkup(mounted[0]);
      assert.equal(passage, '<div id="passage"></div>', 'Unexpected content during game startup');
      openingChecks++;
    }
    const after = palette();
    if (fresh) assert.deepEqual(before, after, 'Prepaint/app mismatch at ' + fragment);
    assert.equal(after.surface, 'game');
    assert.equal(after.theme, settings.resolveTheme(store.getState().theme ?? 'dark'));
    for (const flag of ['viewport-fit=cover', 'maximum-scale=1', 'user-scalable=no']) {
      assert.equal(after.viewport.split(flag).length, 2, 'missing/duplicate mobile inset: ' + flag);
    }
    assert.equal(events.length, count, 'Visiting a deep link rewrote a preference or navigated away');
    assert.equal(hash, fragment);
    runs++;
  }
  return { check, entryForRoute, events, state: store.getState, saved: () => raw, toasts: useToasts.getState };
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
  [record({ ...old, gameMode: 'adventure' }), old],
  [record(studyUser, 0)], [record(studyUser, 999)], [record(studyUser, '1')],
];
for (const [value, overrides] of profiles) {
  const app = session(value);
  const state = app.state();
  assert.deepEqual(Object.fromEntries(validKeys.map(k => [k, state[k]])),
    { ...defaults, ...overrides, gameMode: 'adventure' });
  for (const fn of ['setMotion', 'cycleTheme', 'setTheme', 'setUiEffects']) {
    assert.equal(typeof state[fn], 'function');
  }
  for (const field of ['foreign', 'setGameMode', 'setMode', 'toggleMode']) {
    assert.equal(Object.hasOwn(state, field), false, field);
  }
  for (const hash of routes) app.check(hash);
  assert.equal(app.saved(), value);
  assert.deepEqual(app.events, []);
}
const oldUser = session(record(studyUser));
for (const name of ['home', 'start', 'chapter', 'atlas', 'lab', 'pipeline', 'code', 'first', 'not-found']) {
  assert.equal(oldUser.entryForRoute({ name, guide: true }, 'study'), 'adventure', name);
}
oldUser.check('#/start');
oldUser.check(link, false);
oldUser.check('#/chapter/1.1', false);
assert.equal(oldUser.saved(), record(studyUser), 'Reading must leave the old preference bytes intact');
oldUser.state().setMotion('system');
assert.deepEqual(oldUser.events, ['save:adventure']);
assert.deepEqual(JSON.parse(oldUser.saved()),
  { version: 1, state: { ...studyUser, gameMode: 'adventure', motion: 'system' } });
const resumed = session(oldUser.saved());
resumed.check('');
resumed.check('#/start?guide=1', false);
resumed.check('#/', false);
assert.equal(resumed.state().mode, 'expert');
assert.equal(resumed.state().gameMode, 'adventure');
assert.equal(resumed.state().motion, 'system');
const repaired = session(broken);
repaired.state().setUiEffects('solid');
assert.deepEqual(Object.keys(JSON.parse(repaired.saved()).state).sort(), validKeys.filter(k => k !== 'theme').sort());
assert.equal(JSON.parse(repaired.saved()).state.gameMode, 'adventure');
for (const error of ['quota', 'denied']) {
  const profile = session(record(studyUser), error);
  profile.check('#/world');
  profile.state().setTheme('light');
  assert.equal(profile.state().theme, 'light');
  profile.check('#/start', false);
  profile.state().setTheme('dark');
  assert.equal(profile.state().theme, 'dark');
  assert.equal(profile.state().gameMode, 'adventure');
  profile.check('#/lab', false);
  assert.equal(profile.saved(), record(studyUser));
  assert.deepEqual(profile.events, []);
  assert.equal(profile.toasts().items.at(-1)?.tone, 'warning');
}
console.log('PASS adventure-entry', { profiles: profiles.length, routeChecks: runs, openingChecks, storageFailures: 2 });

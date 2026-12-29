// From web: node --single-threaded scripts/qa/dialog-finish.mjs
// CPU-only material checks. The assembled app also runs voyage-panels,
// playtest-hud and panel-performance for layout, hit tests and timing.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import postcss from 'postcss';
import ts from 'typescript';

const web = new URL('../../', import.meta.url);
const read = name => readFileSync(new URL(name, web), 'utf8');
const ui = 'src/world/ui/';
const entry = 'traveller-dialogs.css';
const files = new Map();
const visit = name => {
  assert.match(name, /^traveller-(dialogs|pages|field)\.css$/);
  assert.ok(!files.has(name), 'Repeated or circular import ' + name);
  const sheet = postcss.parse(read(ui + name), { from: name });
  files.set(name, sheet);
  sheet.walkAtRules('import', rule => {
    const child = /^['"]\.\/([^'"]+)['"]$/.exec(rule.params);
    assert.ok(child, rule.params);
    visit(child[1]);
  });
};
visit(entry);
const isolated = process.argv.includes('--isolated');
if (!isolated) {
  const page = read('src/world/WorldPage.tsx');
  const imports = Array.from(page.matchAll(/^import ['"]([^'"]+\.css)['"]/gm), match => match[1]);
  assert.ok(imports.includes('./ui/' + entry), 'WorldPage must load the atlas finish');
  for (const before of ['field-atlas', 'field-panels', 'storybook', 'amber-surfaces']) {
    const index = imports.indexOf('./ui/' + before + '.css');
    assert.ok(index >= 0 && index < imports.indexOf('./ui/' + entry), before);
  }
}
assert.equal(files.size, 3);
const material = new Set(['background', 'background-color', 'color', 'color-scheme', 'border-color',
  'box-shadow', 'text-shadow', 'scrollbar-color', 'accent-color', 'outline', 'outline-color',
  'outline-offset', 'transition', 'clip-path']);
const vars = new Map(), refs = new Set(), selectors = new Set();
let rules = 0, paints = 0, art = 0;
for (const [name, sheet] of files) {
  sheet.walkRules(rule => {
    rules++;
    const selector = rule.selector.replace(/\s+/g, ' ');
    selectors.add(selector);
    let outer = rule.parent;
    while (outer.type === 'atrule') outer = outer.parent;
    if (outer.type === 'root') {
      assert.ok(selector.startsWith(':root[data-surface=game]'), name + ' unscoped ' + selector);
      if (selector.includes('.overlay')) assert.ok(selector.includes(':not(:has(.ec-shop-head))'), selector);
    }
    assert.doesNotMatch(selector, /\.partner-gestures|\.overlay--parked|\.field-party\b|\.travel-chart__relief|\bcanvas\b/);
  });
  sheet.walkDecls(decl => {
    const { prop, value } = decl;
    const parent = decl.parent.selector;
    assert.ok(!decl.important, name + ' !important on ' + parent);
    if (prop.startsWith('--')) {
      if (parent === ':root[data-surface=game]' && decl.parent.parent.type === 'root') vars.set(prop, value);
    } else {
      assert.ok(material.has(prop), name + ' changes layout or compositing on ' + parent + ' ' + prop);
      assert.notEqual(parent, ':root[data-surface=game]', 'Only variables belong on the game root');
      paints++;
    }
    for (const m of value.matchAll(/var\((--folio-[a-z-]+)/g)) refs.add(m[1]);
    if (prop === 'transition' && value !== 'none') {
      assert.match(parent, /data-motion=full/);
      assert.match(decl.parent.parent.params, /prefers-reduced-motion:no-preference/);
      assert.ok(value.split(',').every(s => /^\s*(color|background-color) 110ms ease-out$/.test(s)));
    }
    if (prop === 'clip-path' || prop === 'text-shadow') assert.equal(value, 'none');
    if (['box-shadow', '--folio-rim', '--folio-bevel', '--depth', '--lift'].includes(prop)) {
      for (const part of postcss.list.comma(value)) {
        const lengths = part.replace(/^inset\s+/, '').split(/\s+/).filter(s => /^-?[.\d]/.test(s));
        if (lengths.length > 2) assert.equal(parseFloat(lengths[2]), 0, 'Blur on ' + parent);
      }
    }
    for (const [,path] of value.matchAll(/url\(['"]?(\/art\/[^)'"]+)/g)) {
      assert.ok(existsSync(new URL('public' + path, web)), path);
    }
    for (const [,encoded] of value.matchAll(/url\("data:image\/svg\+xml,([^"]+)"\)/g)) {
      const svg = decodeURIComponent(encoded);
      assert.match(svg, /^<svg .*<\/svg>$/);
      assert.doesNotMatch(svg, /href|<script|<image|<filter|<mask|<animate|<foreignObject/);
      art++;
    }
  });
}
for (const key of refs) assert.ok(vars.has(key) || key === '--folio-focus', 'Missing ' + key);
const scope = [...selectors].join('\n');
for (const key of ['.dialog__head','.dialog__foot','.dialog__body','.companion-roster','.pc__tab',
  '.party__choice','.album-roll','.pet-album','.town-book','.treasure-book','.guide-visit',
  '.traveller-picker','.field-camp','.wild-encounter','.rpg-forge','.stv','.duel__outcome',
  '.duel__moves','.world__ledger','.world__preferences','.world__save','.travel-chart__index',
  '.voyage-book','.turn-phone','.toast-stack',':focus-visible']) assert.ok(scope.includes(key), key);

// Count JSX entry points rather than occurrences in selectors and comments.
const roots = { shared: [], native: [], custom: [] };
for (const f of readdirSync(new URL('src/world/', web), { recursive: true }).filter(n => n.endsWith('.tsx'))) {
  const source = read('src/world/' + f.replaceAll('\\','/'));
  if (!/<[Dd]ialog\b|role=['"]dialog/.test(source)) continue;
  const ast = ts.createSourceFile(f, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const walk = node => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(ast);
      const name = f.split(/[\\/]/).at(-1);
      if (tag === 'Dialog') roots.shared.push(name);
      else if (tag === 'dialog') roots.native.push(name);
      else if (node.attributes.properties.some(p => ts.isJsxAttribute(p) && p.name.getText(ast) === 'role'
        && p.initializer?.text === 'dialog')) roots.custom.push(name);
    }
    ts.forEachChild(node, walk);
  };
  walk(ast);
}
assert.ok(roots.shared.includes('CompanionRoster.tsx') && roots.shared.includes('TownBook.tsx'));
assert.ok(roots.custom.includes('WorldBattlePanel.tsx') && roots.custom.includes('SkillTreeView.tsx'));
assert.ok(roots.native.includes('PartnerGestures.tsx') && roots.native.includes('TravelChart.tsx'));

// Check the real inks against worst-case opaque artwork, black behind
// the page and white behind the dark binding and its brass engraving.
const token = name => vars.get('--folio-' + name);
// Roster and journal retain their local paintings and the full chart
// keeps its opaque ocean colour. These are also checked at runtime.
assert.match(token('wash'), /^linear-gradient\(121deg/);
assert.match(token('board'), /^linear-gradient\(123deg/);
assert.match(read(ui + 'partner-center.css'), /--pc-scene:\s*url\(['"]\/art\/panels\/first-light\.webp/);
assert.match(read(ui + 'traveller-pages.css'), /background:var\(--folio-wash\),var\(--pc-scene\)/);
assert.match(read(ui + 'traveller-field.css'), /background:var\(--folio-wash\),url\(['"]\/art\/panels\/starfall-lake\.webp/);
assert.match(read(ui + 'field-atlas.css'), /\[data-tab=chart\]\s*\{[^}]*background:\s*#2c8394/);
assert.doesNotMatch(scope, /\[data-tab=chart\]/);
const rgb = hex => hex.slice(1).match(/../g).map(v => parseInt(v,16));
const ink = name => rgb(token(name));
const mix = (a, b, alpha) => a.slice(0,3).map((c,i) => Math.round(c * alpha + b[i] * (1 - alpha)));
const stops = name => [...token(name).matchAll(/#[0-9a-f]{8}/gi)].map(m => rgb(m[0]));
const luminance = color => color.map(c => c / 255).reduce((sum,c,i) =>
  sum + [.2126,.7152,.0722][i] * (c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4), 0);
const ratio = (a,b) => (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
let minimum = 21, pairs = 0;
function check(fg, bg) {
  const score = ratio(luminance(ink(fg)), luminance(bg));
  assert.ok(score >= 4.5, fg + ' over ' + bg + ' contrast ' + score);
  minimum = Math.min(minimum,score);
  pairs++;
}
const washed = stops('wash').map(c => mix(c,[0,0,0],c[3]/255));
assert.equal(washed.length, 3);
for (const paper of [...['paper','card','well','sel','jade','coral'].map(ink), ...washed]) {
  for (const fg of ['ink','quiet','brown','sea','danger']) check(fg,paper);
}
const motif = decodeURIComponent(token('pass'));
const gold = rgb(motif.match(/stroke='(#[0-9a-f]+)'/i)[1]);
const alpha = Number(motif.match(/opacity='([.\d]+)'/)[1]);
assert.equal(stops('heading').length, 3);
for (const stop of stops('heading')) {
  const lightest = mix(gold,mix(stop,[255,255,255],stop[3]/255),alpha);
  for (const fg of ['title','gilt']) check(fg,lightest);
}
for (const bg of ['night','lagoon','action','hover','pressed']) check('title',ink(bg));
console.log(JSON.stringify({status:'PASS',isolated, rules, paints, art, pairs, minimum:+minimum.toFixed(2),
  entryPoints:Object.fromEntries(Object.entries(roots).map(([kind,list]) => [kind,list.length]))}));

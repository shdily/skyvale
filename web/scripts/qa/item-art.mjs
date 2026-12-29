// node --single-threaded scripts/qa/item-art.mjs
// Exercise the real React component without a DOM, browser or graphics context.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const source = file => readFileSync(new URL('../../src/world/' + file, import.meta.url), 'utf8');
const component = ts.transpileModule(source('ui/ItemArt.tsx'), {
  fileName: 'ItemArt.tsx',
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true,
});
assert.deepEqual(component.diagnostics, []);
const output = {};
new Function('require', 'exports', component.outputText)(createRequire(import.meta.url), output);
const { ItemArt } = output;
const base = [
  'heal-low','heal-high','heal-full','cleanse-all','cure-poison','cure-freeze','cure-confusion',
  'bell-resonance','bell-strong','seal-boss','chip-knowledge','crystal-guard','dust-exp',
  'pattern-wind','pattern-tide','pattern-rock','skill-shard','sky-plume','sea-tear','dragon-scale',
];
const herbs = ['mistleaf','sunberry','tidesalt','frostbud','emberroot','starcap','heal-mid','power-tonic','ward-tonic'];
const items = [...base, ...herbs];
const catalog = source('state/items.ts').split('const CATALOG =')[1].split('} as const satisfies')[0];
const keys = [...catalog.matchAll(/^\s*['"]?([\w-]+)['"]?\s*:\s*\{\s*name\s*:/gm)].map(m => m[1]);
for (const id of base) assert.ok(keys.includes(id), 'missing item ' + id);
for (const id of keys) assert.ok(items.includes(id), 'add artwork for ' + id);

// The artwork uses absolute commands. Control points enclose every point on
// a Bezier, so the convex hull gives a conservative clipping check.
function hull(points, segment, depth = 2) {
  if (depth === 0 || segment.length < 3) {
    points.push(...segment);
    return;
  }
  // Split at the midpoint before bounding to allow sweeping outer strokes.
  const left = [], right = [];
  let row = segment;
  while (row.length) {
    left.push(row[0]);
    right.unshift(row.at(-1));
    row = row.slice(1).map(([x,y],i) => [(x + row[i][0])/2,(y + row[i][1])/2]);
  }
  hull(points, left, depth-1);
  hull(points, right, depth-1);
}

function coordinates(path) {
  const tokens = path.match(/[MLHVQCSZ]|-?(?:\d*\.)?\d+/g);
  assert.equal(tokens.join(''), path.replace(/[\s,]/g, ''), path);
  assert.equal(tokens[0], 'M');
  let i = 0, x = 0, y = 0, previous;
  const points = [];
  const number = () => {
    const n = +tokens[i++];
    assert.ok(Number.isFinite(n), path);
    return n;
  };
  while (i < tokens.length) {
    const op = tokens[i++];
    if (op === 'Z') continue;
    const segment = op === 'M' ? [] : [[x,y]];
    if (op === 'S') {
      assert.ok(previous);
      segment.push([2*x - previous[0], 2*y - previous[1]]);
    }
    previous = undefined;
    if (op === 'C') segment.push([number(),number()]);
    if (op === 'Q' || op === 'S' || op === 'C') {
      previous = [number(), number()];
      segment.push(previous);
    }
    if (op !== 'V') x = number();
    if (op !== 'H') y = number();
    segment.push([x,y]);
    hull(points, segment);
  }
  return points;
}

function bounds(svg, id) {
  const angle = Number(svg.match(/rotate\((-?\d+) 32 32\)/)?.[1] ?? 0) * Math.PI/180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [mark] of svg.matchAll(/<(?:path|circle)\b[^>]*>/g)) {
    const attrs = Object.fromEntries([...mark.matchAll(/([\w-]+)="([^"]+)"/g)].map(m => m.slice(1)));
    const transform = attrs.transform?.match(/^translate\((\d+) (\d+)\) scale\((\d+)\)$/);
    if (attrs.transform) assert.ok(transform, attrs.transform);
    const [,tx,ty,s] = transform?.map(Number) ?? [0,0,0,1];
    const radius = Number(attrs.r ?? 0) + Number(attrs['stroke-width'] ?? 0)/2;
    const geometry = attrs.d ? coordinates(attrs.d) : [[Number(attrs.cx),Number(attrs.cy)]];
    for (const [px,py] of geometry) {
      const x = tx + s*px - 32, y = ty + s*py - 32;
      const u = 32 + x*cos - y*sin, v = 32 + x*sin + y*cos;
      x0 = Math.min(x0, u-radius); x1 = Math.max(x1, u+radius);
      y0 = Math.min(y0, v-radius); y1 = Math.max(y1, v+radius);
    }
  }
  assert.ok(x0 >= 0 && y0 >= 0 && x1 <= 64 && y1 <= 64, id + ' clipping ' + [x0,y0,x1,y1]);
  assert.ok(x1-x0 >= 39 && y1-y0 >= 44, id + ' silhouette is too small');
  return [x1-x0, y1-y0];
}

const sizes = [24, undefined, 48, 96];
const props = [...items.flatMap(id => sizes.map(size => ({id,size}))), {id:'__proto__'}, {id:'unknown'}];
const tree = createElement(Fragment, null, ...props.map(p => createElement(ItemArt, p)));
const markup = renderToStaticMarkup(tree);
const svgs = [...markup.matchAll(/<svg\b.*?<\/svg>/gs)].map(m => m[0]);
assert.equal(svgs.length, props.length);
const allIds = new Set(), motifs = new Map();
let maxNodes = 0, minEdge = Infinity;
for (const [i,svg] of svgs.entries()) {
  const {id, size = 48} = props[i];
  assert.ok(svg.includes('width="' + size + '"') && svg.includes('height="' + size + '"'), id);
  assert.match(svg, /viewBox="0 0 64 64"/);
  assert.match(svg, /aria-hidden="true"/);
  assert.doesNotMatch(svg, /<(?:image|text|rect|filter|foreignObject|script|animate)\b|href=|NaN|undefined|Infinity/);
  const locals = [...svg.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  const refs = [...new Set([...svg.matchAll(/url\(#([^)]+)\)/g)].map(m => m[1]))];
  assert.deepEqual(locals.sort(), refs.sort(), id);
  for (const uid of locals) {
    assert.ok(!allIds.has(uid), 'duplicate gradient ' + uid);
    allIds.add(uid);
  }
  const signature = [...svg.matchAll(/ d="([^"]+)"/g)].map(m => m[1]).join('|');
  if (motifs.has(id)) assert.equal(motifs.get(id), signature);
  else {
    motifs.set(id, signature);
    minEdge = Math.min(minEdge, ...bounds(svg,id));
  }
  maxNodes = Math.max(maxNodes, svg.match(/<[a-z]/g).length);
}
assert.equal(motifs.get('__proto__'),motifs.get('unknown'));
assert.equal(new Set(motifs.values()).size, items.length + 1);
assert.ok(maxNodes <= 40, 'review SVG node count ' + maxNodes);
console.log(JSON.stringify({items: items.length, catalog: keys.length, instances: svgs.length, uniqueGradients: allIds.size, maxNodes,
  minEnvelopePxAt24: +(24*minEdge/64).toFixed(1), result:'PASS'}));

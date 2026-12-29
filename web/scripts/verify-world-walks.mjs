#!/usr/bin/env node
// Node 24+. From the repo root: node --single-threaded --experimental-transform-types web/scripts/verify-world-walks.mjs
// An optional source checkout lets a staged guide be verified against a different tree.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.argv[2] ?? fileURLToPath(new URL('../../', import.meta.url));
const src = pathToFileURL(resolve(root, 'web/src') + sep).href;
const read = url => readFileSync(url, 'utf8').replace(/\r\n/g, '\n');

// Import the same data tables as the game, without bundling or starting a renderer.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const file = specifier.startsWith('@/') ? new URL(specifier.slice(2), src)
      : specifier.startsWith('.') && context.parentURL?.startsWith(src)
        ? new URL(specifier, context.parentURL) : undefined;
    if (!file) return next(specifier, context);
    if (file.pathname.endsWith('.json')) {
      return { url: file.href, importAttributes: { type: 'json' }, shortCircuit: true };
    }
    for (const suffix of ['.ts', '/index.ts']) {
      if (existsSync(new URL(file.href + suffix))) return { url: file.href + suffix, shortCircuit: true };
    }
    return next(file.href, context);
  },
});
const { SETTLEMENTS, FRONTIER_SITES } = await import(src + 'world/graph/outerRanges.ts');
const { EXPEDITION_PLACES } = await import(src + 'world/graph/expeditionLayout.ts');
const { HARBOR_MEADOW } = await import(src + 'world/render/adventureLocations.ts');
const { CITY_WARP } = await import(src + 'world/graph/windReach.ts');
const { SKY_STOPS, SKY_PORTS } = await import(src + 'world/graph/skyTrail.ts');
const { SKY_BRIDGES } = await import(src + 'world/graph/skyCapital.ts');
const { CITY_VISITS } = await import(src + 'world/graph/cityGuide.ts');
const { SECRET_SITES } = await import(src + 'world/graph/secretSites.ts');
const { TREASURE_REGIONS, TREASURE_SITES } = await import(src + 'world/rpg/treasureSites.ts');
hooks.deregister();

const stations = [HARBOR_MEADOW, ...FRONTIER_SITES, ...SETTLEMENTS, ...EXPEDITION_PLACES, CITY_WARP, ...SKY_STOPS];
const targets = [...SECRET_SITES, ...TREASURE_SITES, ...CITY_VISITS, ...SKY_STOPS];
const regions = { ...TREASURE_REGIONS, sky: SKY_STOPS.find(s => s.island === 'capital') };
function find(items, id) {
  const matches = items.filter(p => p.id === id);
  assert.equal(matches.length, 1, 'Missing or ambiguous route ID: ' + id);
  return matches[0];
}

function leg(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const index = (Math.round(Math.atan2(dx, -dz) * 4 / Math.PI) + 8) % 8;
  return { direction: '北 东北 东 东南 南 西南 西 西北'.split(' ')[index], distance: Math.hypot(dx, dz) };
}

const guide = read(new URL('../../docs/world-walks.zh-CN.md', import.meta.url));
const page = read(new URL('world/WorldPage.tsx', src));
const chart = read(new URL('world/ui/TravelChart.tsx', src));
const routeChart = page.match(/function chartSites\(\)[\s\S]*?return sites;/)?.[0] ?? '';
for (const group of ['SETTLEMENTS', 'FRONTIER_SITES', 'HARBOR_MEADOW', 'EXPEDITION_PLACES', 'CITY_WARP', 'SKY_STOPS']) {
  assert.ok(routeChart.includes(group), 'Missing from travel chart: ' + group);
}
const actions = page.match(/const SECRET_ACTIONS\s*=\s*\{([^}]+)\}/)?.[1] ?? '';
const secretActions = new Map([...actions.matchAll(/(\w+)\s*:\s*['"]([^'"]+)['"]/g)]
  .map(([, kind, name]) => [kind, name]));
const rows = guide.split('\n').filter(line => line.startsWith('| ') && !line.startsWith('| ---'))
  .map(line => line.slice(2, -2).split(' | '));
const routes = rows.filter(row => row.length === 5).slice(1);
const keys = rows.filter(row => row.length === 3).slice(1);
assert.equal(routes.length, 8);
assert.equal(keys.length, routes.length);
assert.equal(rows.length, routes.length * 2 + 2);
const checked = new Set();
function key(value) {
  const id = value.match(/^\x60([a-z0-9-]+)\x60$/)?.[1];
  assert.ok(id && !checked.has(id), 'Invalid or repeated ID: ' + value);
  checked.add(id);
  return id;
}
function contains(text, label) {
  assert.ok(label && text.includes(label), 'Missing or stale route text: ' + label);
}
const covered = new Set();
let legs = 0;
for (const [index, [area, start, directions, end, tip]] of routes.entries()) {
  const [areaKey, startKey, endKeys] = keys[index];
  const region = key(areaKey);
  assert.equal(area, regions[region]?.name, region);
  covered.add(region);
  const origin = find(stations, key(startKey));
  const stops = endKeys.split(' → ').map(k => find(targets, key(k)));
  const target = stops.at(-1);
  assert.equal(origin.name, start, origin.id);
  assert.equal(target.name, end, target.id);
  if (origin.landing) contains(tip, origin.landing.name);
  let previous = origin.landing ?? origin;
  const steps = [];
  for (const stop of stops) {
    if (region === 'sky') {
      assert.ok(SKY_BRIDGES.some(b => b.from === previous.island && b.to === stop.island),
        'Missing bridge from ' + previous.name + ' to ' + stop.name);
    }
    const { direction, distance } = leg(previous, stop);
    steps.push(direction + ' ' + Math.round(distance) + ' 米');
    previous = stop;
    legs++;
  }
  assert.equal(directions, steps.join(' → '), target.id);
  if (region === 'sky') {
    assert.equal(origin.id, 'sky-high-relay');
    assert.equal(target.id, 'sky-high-capital');
    assert.equal(stops.length, 3);
    contains(tip, stops.slice(0, -1).map(s => s.name).join('、'));
    for (const site of [origin, target]) contains(tip, site.name + '（' + site.y + ' 米）');
    assert.equal(origin.x, SKY_PORTS.down.x);
    assert.equal(origin.z, SKY_PORTS.down.z);
    assert.equal(origin.y, SKY_PORTS.down.y);
    continue;
  }
  assert.equal(stops.length, 1);
  if (region === 'orchard') {
    assert.equal(target.street, origin.id);
    contains(tip, target.npc.name.split(' · ').reverse().join(''));
    contains(tip, '「' + target.title + '」');
    contains(tip, '「' + target.action + '」');
  } else {
    assert.equal(target.region, region, target.id);
    const action = target.kind === 'fine' ? '打开宝箱' : secretActions.get(target.kind);
    contains(page, action);
    contains(tip, '「' + action + '」');
  }
}
assert.deepEqual(covered, new Set(Object.keys(regions)));
for (const [site, suffix] of [[CITY_WARP, ''], [SKY_PORTS.up, ''], [SKY_PORTS.down, '的返程口']]) {
  const code = '\x60' + site.id + '\x60';
  contains(guide, site.name + suffix + '（' + code + '）');
  key(code);
}
assert.equal(CITY_WARP.id, 'sky-windward');
const ascent = guide.split('\n').find(line => line.startsWith('**第一次上云桥**')) ?? '';
for (const site of [CITY_WARP, SKY_PORTS.up, SKY_PORTS.down]) contains(ascent, site.name);
assert.equal(checked.size, [...guide.matchAll(/\x60([^\x60\n]+)\x60/g)].length, 'Unchecked ID in guide');
for (const [source, labels] of [[chart, ['查找', '传送', '待解锁']], [page, ['乘风上行', '返回地表']]]) {
  for (const label of labels) {
    contains(source, label);
    contains(guide, '「' + label + '」');
  }
}
console.log('PASS world-walks | areas=' + covered.size + ' | ids=' + checked.size + ' | legs=' + legs);

// CPU-only. Run from the checkout root or web/. No browser profile or disk cache.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const text = file => readFileSync(join(root, file), 'utf8').replace(/^\uFEFF/, '');
const json = file => JSON.parse(text(file));
const rpg = file => json('web/src/world/rpg/' + file + '.json');
const contract = text('docs/contracts/names.md');
const rows = [...contract.matchAll(/^\| \x60([^|]+)\x60 \| ((?:&#x[\da-f]+;)+) \| ([^|]+) \|$/gim)]
  .map(([, id, raw, name]) => ({ id, name, old: raw.replace(/&#x([\da-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16))) }));
assert.ok(rows.length >= 304, 'Incomplete name contract');
const stable = rows.filter(row => row.id !== '—');
const labels = new Map(stable.map(row => [row.id, row.name]));
assert.equal(labels.size, stable.length, 'Repeated stable ID in name contract');

const skip = /(^|\/)(node_modules|dist[^/]*|coverage|\.cache|\.vite|private-assets|hd-pack|modeling-guide|model|playwright-report|test-results)(\/|$)/;
function* tree(prefix) {
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const file = prefix + '/' + entry.name;
    if (skip.test(file) || entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) yield* tree(file);
    else if (entry.isFile()) yield file;
  }
}
function* sources() {
  if (existsSync(join(root, '.git'))) {
    const tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'web', 'docs', 'README*.md'], { cwd: root, encoding: 'utf8', maxBuffer: 16 << 20 });
    yield* tracked.split('\0').filter(p => p && !skip.test(p) && existsSync(join(root, p)) && realpathSync(join(root, p)) === resolve(root, p));
  } else {
    yield* readdirSync(root).filter(f => /^README.*\.md$/.test(f));
    yield* tree('web');
    yield* tree('docs');
  }
}

// Scan the longest phrase first: a valid current name can contain a former short name.
const current = new Set(rows.map(r => r.name));
const retired = new Set(rows.filter(r => r.old !== r.name).map(r => r.old));
const escapePattern = s => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
const matcher = new RegExp([...new Set([...current, ...retired])].sort((a,b) => b.length-a.length).map(escapePattern).join('|'), 'g');
const variants = /(?:qinglan\s+chronicles|echo\s+isles)/i;
const required = new Set(['web/index.html', 'web/src/world/WorldPage.tsx', 'web/src/world/graph/cityGuide.ts',
  'web/public/manifest.json', 'README.md', 'README.zh-CN.md', 'docs/contracts/names.md']);
let scanned = 0;
const failures = [];
for (const file of sources()) {
  if (!/\.(?:[cm]?[jt]sx?|css|html|jsonc?|webmanifest|mdx?|txt|py|svg|ya?ml|csv|xml)$/i.test(file)) continue;
  const content = text(file);
  required.delete(file);
  scanned++;
  for (const match of content.matchAll(matcher)) {
    if (retired.has(match[0])) failures.push(file + ':' + content.slice(0,match.index).split('\n').length + ': ' + match[0]);
  }
  if (variants.test(content)) failures.push(file + ': retired English name');
}
assert.deepEqual([...required], [], 'Name audit skipped expected source files');
assert.deepEqual(failures, [], 'Retired display names remain\n' + failures.slice(0, 15).join('\n'));

const companion = rpg('companionSpecies');
const expanded = rpg('petSpeciesExpanded').species;
const { regions } = rpg('newRegions');
const { gyms } = rpg('gymLeaders');
const sanctuaries = rpg('sanctuaryContent');
const entries = object => Object.entries(object).map(([id, v]) => ({ id, name: v.name }));
// Regional inhabitants are also dex entries. Cross-check the area catalogue
// against those entries without counting a second copy as another species.
const travellers = entries(companion.species);
const wild = entries(expanded);
const original = wild.filter(({id}) => !expanded[id].native);
const regional = wild.filter(({id}) => expanded[id].native);
const species = [...travellers, ...wild];
const wildIds = wild.map(pet => pet.id).sort();
const originalIds = original.map(pet => pet.id).sort();
const entities = [
  ...species, ...Object.values(companion.evolution).flat().map(e => ({ id: e.to, name: e.formName })),
  ...rpg('adversaries'), ...sanctuaries.map(s => s.eliteEnemy), ...gyms, ...gyms.map(g => g.leader),
  ...rpg('trainerContent').trainers, ...rpg('npcs').npcs, ...regions,
];
assert.equal(new Set(species.map(e => e.name)).size, species.length, 'Ambiguous species name');
assert.equal(species.length, 100);
assert.equal(wildIds.length, 87);
assert.equal(gyms.length, 8);
assert.equal(new Set(entities.map(e => e.id)).size, entities.length, 'Duplicate entity ID');
const drift = entities.filter(({ id, name }) => labels.get(id) !== name)
  .map(({ id, name }) => ({ id, contract: labels.get(id), runtime: name }));
assert.deepEqual(drift, [], 'Name or ID drift: ' + JSON.stringify(drift));
assert.equal(entities.length, labels.size, 'Missing entity');
for (const member of gyms.flatMap(g => g.team)) assert.ok(labels.has(member.speciesId), member.speciesId);

// Load the real route tables, city bindings and migration readers without starting the client.
const entry = [
    'export { BRAND, BRAND_TITLE } from "./app/brand";',
    'export { CITY_VISITS, hostsByPerson, SERVICE_NAME } from "./world/graph/cityGuide";',
    'export { merchants, courtiers, citizenAt } from "./world/render/citizens";',
    'export { streetRoute, straightWalk } from "./world/graph/streetRoute";',
    'export { completeCommission, readTownLife } from "./world/rpg/townLife";',
    'export { DEX_VERSION, readDexState } from "./world/rpg/petDex";',
    'export { ENCOUNTER_REGIONS, FIELD_REGIONS, TIME_SLOTS, TIME_SLOT_LABELS, WILD_WEATHER_LABELS, timeSlotAt, habitatHint, availableIn } from "./world/rpg/wildEncounter";',
    'export { CLOCKS, readClock, weatherAt } from "./world/render/regionalSky";',
    'export { readTrail } from "./world/rpg/fieldTrail";',
    'export { WILD_BIOMES, ROAMING_SPOTS } from "./world/render/roamingCatalog";',
    'export { SKY_PASSAGES } from "./world/render/skyPassages";',
    'export { TREASURE_REGIONS, TREASURE_FLIGHTS, TREASURE_SITES, TREASURE_KINDS, readTreasure, treasureStatus } from "./world/rpg/treasure";',
    'export { SETTLEMENTS, FRONTIER_SITES } from "./world/graph/outerRanges";',
    'export { HALL_STOPS } from "./world/graph/hallStops";',
    'export { CITY_WARP, PLATFORMS, windObjective } from "./world/graph/windReach";',
    'export { SKY_STOPS, SKY_PORTS, SKY_ALL, skyPort, skyHint } from "./world/graph/skyTrail";',
    'export { EXPEDITION_PLACES } from "./world/graph/expeditionLayout";',
    'export { ADVENTURE_GATES, ADVENTURE_CAMPS, HARBOR_MEADOW } from "./world/render/adventureLocations";',
    'export { WORLD_ISLANDS, WORLD_SECTORS } from "./world/graph/worldContent";',
    'export { RIDGE_HIKE, HIKE_REWARD } from "./world/rpg/ridgeHike";',
    'export { MECHANISMS } from "./world/rpg/hallStudies";',
    'export { WILD_HABITATS } from "./world/rpg/wildHabitats";',
    'export { FIELD_TRIALS } from "./world/rpg/fieldTrials";',
    'export { SANCTUARIES, sanctuaryApproach, getSanctuaryUnlockState } from "./world/rpg/sanctuaries";',
    'export { COMPANION_ABILITY_LABELS, companionById } from "./world/rpg/modelCompanions";',
    'export { expandedSpeciesById } from "./world/rpg/petStats";',
].join('\n');

// Node 24 --experimental-transform-types can read the public tables directly.
// Resolve the same extensionless paths, JSON and @/ aliases as the web client.
async function loadTables() {
  const moduleURL = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
  if (process.features.typescript === 'transform') {
    const { registerHooks } = await import('node:module');
    const src = pathToFileURL(join(root, 'web/src') + '/').href;
    const url = moduleURL(entry);
    const hooks = registerHooks({
      resolve(specifier, context, next) {
        const parent = context.parentURL === url ? src : context.parentURL;
        const file = specifier.startsWith('@/') ? new URL(specifier.slice(2), src)
          : specifier.startsWith('.') && parent?.startsWith(src) ? new URL(specifier, parent)
          : undefined;
        if (!file) return next(specifier, context);
        if (file.pathname.endsWith('.json')) return { url:file.href, importAttributes:{type:'json'}, shortCircuit:true };
        for (const suffix of ['.ts', '/index.ts']) {
          if (existsSync(new URL(file.href + suffix))) return { url:file.href + suffix, shortCircuit:true };
        }
        return next(file.href, context);
      },
    });
    try { return await import(url); } finally { hooks.deregister(); }
  }
  const { build } = await import('esbuild');
  const bundles = await build({
    absWorkingDir: join(root, 'web'), platform: 'node', format: 'esm', bundle: true, write: false,
    stdin: { resolveDir: join(root, 'web/src'), contents: entry },
  });
  return import(moduleURL(bundles.outputFiles[0].contents));
}
const game = await loadTables();
const { BRAND, BRAND_TITLE, CITY_VISITS, SERVICE_NAME } = game;
const html = text('web/index.html');
for (const file of ['README.md', 'README.zh-CN.md']) {
  assert.ok(text(file).includes('# ' + BRAND_TITLE), file + ': unexpected brand title');
}
const manifest = json('web/public/manifest.json');
assert.equal(manifest.name, BRAND_TITLE);
assert.equal(manifest.short_name, BRAND.zh);
assert.ok(html.includes('<title>' + BRAND_TITLE + '</title>') && html.includes('content="' + BRAND.zh + '"'));
assert.ok(html.includes('>' + BRAND.subtitle + '</span>'));
const hostOrder = ['courier', 'orchard', 'oven', 'nursery', 'loom', 'guild', 'outpost', 'garden', 'academy', 'falcon', 'arena', 'sanctum'];
assert.deepEqual(CITY_VISITS.map(s => s.job), hostOrder);
assert.equal(game.hostsByPerson.size, 12);
const marketPrefix = rows.find(row => row.name === '归帆集').old;
const town = game.readTownLife({ sightings: ['mist-fox', 'fluff-sparrow'] });
for (const [group, prefix] of [[game.merchants, marketPrefix], [game.courtiers, '云冠王城']]) {
  group.forEach((npc, index) => assert.equal(npc.id, prefix+'-'+index, 'Historical citizen ID'));
}
for (const stop of CITY_VISITS) {
  assert.equal(stop.id, 'city-'+stop.job);
  assert.equal(game.hostsByPerson.get(stop.npc), stop);
  assert.equal(stop.npc.district, game.SETTLEMENTS.find(s => s.id === stop.street)?.name);
  assert.ok(SERVICE_NAME[stop.service]);
  assert.equal(game.citizenAt(stop.x, stop.z), stop.npc, 'Wrong host at ' + stop.id);
  let from = game.SETTLEMENTS.find(s => s.id === stop.street).landing;
  const route = game.streetRoute(stop.street, from, stop);
  assert.equal(route.at(-1), stop);
  for (const to of route) {
    assert.ok(game.straightWalk(from, to, .45), 'Blocked street to ' + stop.id);
    from = to;
  }
  const result = game.completeCommission(town, {job: stop.job, score: 9}, '2026-12-12', {catchCount: 1, wins: 1});
  assert.ok(result.ok, stop.job + ' ' + result.message);
}
assert.equal(Object.keys(town.seals).length, 12);
assert.deepEqual(game.readTownLife(JSON.parse(JSON.stringify(town))), town);
function roundTripDex(ids, version) {
  const entries = Object.fromEntries(ids.map(id => [id, {caught:true, captures:1}]));
  const dex = game.readDexState({ version, entries });
  assert.deepEqual(Object.keys(dex.entries).sort(), ids);
  assert.deepEqual(game.readDexState(JSON.parse(JSON.stringify(dex))), dex);
  return dex;
}
const legacyDex = roundTripDex(originalIds);
assert.ok(legacyDex.legacyEarned?.includes('dex-complete'), 'Unclaimed legacy collection reward');
const dex = roundTripDex(wildIds, game.DEX_VERSION);
assert.equal(dex.legacyEarned, undefined, 'Current saves must not acquire legacy rewards');
assert.ok(game.ENCOUNTER_REGIONS.some(region => region.id === 'qinglan-meadow'));
for (const key of ['mtlab.game.v1','mtlab.progress.v1','mtlab.world.checkpoint.v1','mtlab.world.quests.v1','echo-isles-playtest',"'echo-isles'"]) {
  assert.ok(text('web/src/app/appSave.ts').includes(key), 'Legacy save key ' + key);
}
assert.ok(text('web/src/app/SaveService.ts').includes("'echo-isles-save'"));
const ui = file => text('web/src/world/ui/' + file);
const world = text('web/src/world/WorldPage.tsx');
// Reuse the chart's own label and layer construction. The component closes over
// progress and click handlers. Only the synchronous list builder runs here.
function readMapIndex(skyStamps, skyHigh = false, { opened = true, playtest = false } = {}) {
  const gates = world.match(/^const GATE_PLACES = ADVENTURE_GATES\.map\([\s\S]*?^\}\)\);/m)?.[0];
  const list = world.match(/function chartSites\(\): ChartSite\[\] \{[\s\S]*?return sites;\s*\}/)?.[0];
  const layers = ui('TravelChart.tsx').match(/const filters\s*=\s*(\{[^{}]*\})\s*as const/)?.[1];
  assert.ok(gates && list && layers, 'Travel chart source changed. Check the map index reader.');
  const source = [gates, list.replaceAll(': ChartSite[]', ''), '({sites:chartSites(),layers:' + layers + '})'].join('\n');
  const chart = runInNewContext(source, {
    ...game, playtest, skyHigh, game:{completed:{}, defeatedEnemies:{}, hallSeals:{}, windSignals:0, skyStamps},
    adventureFlow:{gate1Unlocked:opened, gate2Unlocked:opened}, regionOpen:() => opened,
    stamps:0, hikeTarget:game.RIDGE_HIKE[0],
  }, {filename:'WorldPage.chartSites.js', timeout:1000});
  return {markers:Array.from(chart.sites), layerNames:chart.layers};
}
const {markers, layerNames} = readMapIndex();
assert.equal(new Set(markers.map(m => m.id)).size, markers.length, 'Repeated travel ID');
for (const m of markers) {
  const landing = m.landing ?? m;
  assert.ok(m.id && m.name && Number.isFinite(landing.x) && Number.isFinite(landing.z), 'Bad chart entry: ' + m.id);
}
const historicalSites = [
  'sector-start sector-arch sector-deep gate-0 gate-1 sky-windward bell-market cloud-crown',
  'hall-harbor hall-summit-east hall-orrery hall-tempest vista-golden-rim vista-mirror-falls vista-amethyst-coast harbor-meadow',
  'tide-pools coral-fan shell-bay opal-reef cedar-saddle white-comb sunset-shelf copper-crown north-sky sunfield mist-summit',
  'agate-fork poppy-pass longwall violet-shelf icefield west-light orchard cloud-dial glass-hill sun-hill red-quarry glacier-beacon',
  'snow-lanterns polar-orbit whale-fjord ice-arch glow-cap silk-pagoda lotus-bay red-sails',
  'dawn-cavern waterfall-grotto mirror-illusion tide-echo-ruins seed-hollow shale-creek wind-perch resonant-cairn ward-crossing wind-span',
  'ridge-hike-0 ridge-hike-1 ridge-hike-2 ridge-hike-3',
].join(' ').split(' ');
for (const id of historicalSites) assert.ok(markers.some(m => m.id === id), 'Missing historical marker ' + id);
assert.equal(markers.filter(site => !site.high).length, 82, 'Legacy map entries');
assert.equal(markers.length, 89);
// One lower-world route predates cloud travel. Reusing its ID for the
// capital would silently redirect existing waypoints and checkpoints.
const { CITY_WARP, SKY_PORTS, SKY_STOPS, SKY_ALL } = game;
const post = markers.find(site => site.id === 'sky-windward');
assert.equal(post.name, '云帆驿');
assert.equal(post.arrival.name, '驿站南台');
assert.equal(post.id, CITY_WARP.id);
assert.ok(!post.high && !post.warpLocked);
assert.equal(SKY_STOPS.length, 7);
assert.equal(SKY_ALL, 127);
assert.deepEqual(SKY_STOPS.map(stop => stop.stamp), [1,2,4,8,16,32,64]);
assert.deepEqual(SKY_STOPS.map(stop => stop.y), [720,739,761,780,795,809,794]);
assert.equal(SKY_STOPS.find(stop => stop.id === 'sky-high-capital')?.name, '天空之城');
assert.equal(SKY_PORTS.up.name, '升云风道');
assert.equal(SKY_PORTS.down.name, '乘云渡');
for (const [port, high] of [[SKY_PORTS.up, false], [SKY_PORTS.down, true]]) {
  assert.equal(game.skyPort(port, high), port);
  assert.equal(game.skyPort(port, !high), undefined);
}
checkTable('云帆驿与天空之城', SKY_STOPS.map(stop =>
  [stop.id, stop.name, String(stop.y), String(stop.stamp)]), 7);
for (const stamps of [undefined, 0, ...SKY_STOPS.map(s => s.stamp), SKY_ALL]) {
  const high = !!stamps;
  const indexed = stamps === undefined ? markers : readMapIndex(stamps, high).markers;
  assert.equal(indexed.filter(m => m.high).length, 7);
  for (const stop of SKY_STOPS) {
    const site = indexed.find(m => m.id === stop.id);
    assert.ok(site?.high && site.layer === 'routes' && site.name === stop.name, stop.id);
    assert.equal(site.y, stop.y, stop.id);
    assert.equal(site.warpLocked, !(stamps & stop.stamp), 'Independent sky stamp: ' + stop.id);
    assert.ok(site.hint.includes(stop.y + ' 米') && site.hint.includes(high ? SKY_PORTS.down.name : post.name),
      'Altitude or transfer point: ' + stop.id);
  }
}
for (const site of readMapIndex(SKY_ALL, true, {opened:false}).markers.filter(m => m.high)) {
  assert.equal(site.warpLocked, true, 'Cloud stamps must not bypass regional gates');
}
// A fresh playtest has no earned stamps. Its map still offers every warp,
// including the camps, which keep a dedicated return action.
const preview = readMapIndex(0, false, {opened:false, playtest:true});
for (const site of preview.markers) {
  if (site.kind === 'camp') assert.equal(site.disabled, false, site.id);
  else assert.ok(!site.warpLocked && typeof site.warp === 'function', 'Playtest warp: ' + site.id);
}

// Exercise the real checkpoint decoder with a memory-only record. Track IDs
// are independent of the current layer, even for overlapping x/z coordinates.
const checkpointSource = text('web/src/world/state/explorationCheckpoint.ts');
const reader = checkpointSource.match(/^export function readExplorationCheckpoint\(\): ExplorationCheckpoint \| null (\{[\s\S]*?^\})/m);
assert.ok(reader, 'Checkpoint reader changed');
const decodeCheckpoint = runInNewContext('(readSaveRecord) => ' +
  reader[1].replace(' as Partial<ExplorationCheckpoint> | undefined', ''), {}, { timeout: 1000 });
for (const skyCapital of [undefined, false, 'true', true]) {
  for (const trackId of [post.id, ...SKY_STOPS.map(s => s.id)]) {
    const saved = { ...game.PLATFORMS.center, yaw: 0, trackId, skyCapital };
    const decoded = decodeCheckpoint(key => key === 'checkpoint' ? saved : undefined);
    assert.equal(decoded.trackId, trackId);
    assert.equal(decoded.skyCapital, skyCapital === true ? true : undefined);
  }
}
const stampRule = text('web/src/app/gameState.ts').match(/^\s*skyStamps:\s*(Number\.isInteger\(parsed\.skyStamps\).*),$/m);
assert.ok(stampRule, 'Check skyStamps save reader');
const readStamps = runInNewContext('(parsed) => ' + stampRule[1], {}, { timeout: 1000 });
for (const mask of [undefined, null, -1, 1.5, '1', SKY_ALL + 1]) assert.equal(readStamps({skyStamps:mask}), 0);
for (let mask=0; mask<=SKY_ALL; mask++) assert.equal(readStamps({skyStamps:mask}), mask);
assert.deepEqual(CITY_VISITS.map(s => Number(s.npc.id.split('-').at(-1))), [22,20,23,18,21,19,11,7,8,9,6,10]);
const stations = [...contract.matchAll(/^\| \x60(island-\d+-\d+)\x60 \| ([^|]+) \| ([^|]+) \|$/gm)];
assert.equal(stations.length, 21, 'Missing station mappings');
assert.deepEqual(game.WORLD_ISLANDS.map(i => [i.id, i.stationName]), stations.map(m => [m[1], m[2]]),
  'Adventure station names or IDs differ from the name contract');
// New tables use public IDs directly. Keep them separate from the encoded rename history.
function table(title) {
  const parts = contract.replaceAll('\r', '').split('\n## ' + title + '\n');
  assert.equal(parts.length, 2, 'Missing or repeated table: ' + title);
  return parts[1].split('\n## ')[0].split('\n').filter(line => line.startsWith('| ')).slice(2)
    .map(line => line.slice(2,-2).split(' | ').map(cell => cell.replaceAll('\x60', '')));
}
function checkTable(title, expected, total) {
  const actual = table(title);
  assert.equal(actual.length, total, title);
  assert.deepEqual(actual, expected, title + ' · display name or ID drift');
  return actual;
}
// Assert both lookup directions, independent of how the document is sorted.
// The first column is always an ID. Towns use personal names, not job titles,
// for reverse lookup. On the map the visible category also disambiguates hikes.
const canonical = value => value.normalize('NFKC').replace(/[\s·]+/g, '');
function compareIndex(title, expected, actual, total, displayKey) {
  function index(records, source) {
    assert.equal(records.length, total, title + ' · ' + source + ' count');
    const forward = new Map(), reverse = new Map();
    for (const record of records) {
      const [id, ...fields] = record;
      assert.ok(id && fields.every(value => typeof value === 'string' && value.trim()), title + ' · empty field: ' + id);
      assert.ok(!forward.has(id), title + ' · repeated ID: ' + id);
      const name = canonical(displayKey(record));
      assert.ok(name && !reverse.has(name), title + ' · ambiguous label: ' + name);
      forward.set(id, fields);
      reverse.set(name, id);
    }
    return {forward, reverse};
  }
  const doc = index(expected, 'contract'), live = index(actual, 'game');
  for (const [id, fields] of doc.forward) {
    assert.deepEqual(live.forward.get(id), fields, title + ' · missing or changed: ' + id);
  }
  for (const [key, id] of live.reverse) {
    assert.equal(doc.reverse.get(key), id, title + ' · reverse lookup: ' + key);
  }
}
const simpleLabel = row => row[1];
for (const [title, group, count] of [
  ['初始伙伴', travellers, 13], ['野外精灵', original, 51], ['区域精灵', regional, 36],
]) {
  compareIndex(title, table(title).map(([id,,name]) => [id,name]),
    group.map(({id,name}) => [id,name]), count, simpleLabel);
}
compareIndex('区域精灵归属', regions.flatMap(region => region.pets.map(pet => [pet.id, pet.name, region.id])),
  regional.map(({id,name}) => [id, name, expanded[id].native.regionId]), 36, simpleLabel);
compareIndex('遗迹与地图地区', table('遗迹与地图地区').map(([id,name]) => [id,name]),
  game.WORLD_ISLANDS.map(({id,stationName}) => [id,stationName]), 21, simpleLabel);
for (const island of game.WORLD_ISLANDS) {
  assert.equal(island.id, 'island-' + island.chapterId.replace('.', '-'));
  assert.equal(island.title, island.stationName, island.id);
}

const people = [...game.merchants,...game.courtiers];
const prefixEscapes = Array.from(marketPrefix, c => '\\u' + c.codePointAt(0).toString(16).padStart(4,'0')).join('');
assert.equal(game.merchants.length, 38);
assert.equal(game.courtiers.length, 24);
compareIndex('双城居民稳定 ID', table('双城居民稳定 ID'), people.map(person => {
  assert.equal(person.district, game.SETTLEMENTS.find(city => city.id === person.street)?.name, person.name);
  const key = person.id.replace(marketPrefix, prefixEscapes);
  return [key, person.street, person.district, person.name, game.hostsByPerson.get(person)?.id ?? '—'];
}), 62, row => row[3].split(' · ')[0]);

compareIndex('群岛地图快旅点', table('群岛地图快旅点'),
  markers.map(site => [site.id,site.layer,layerNames[site.layer],site.name]), 89, row => row[2] + '/' + row[3]);
compareIndex('试玩 · 群岛地图快旅点', table('群岛地图快旅点'),
  preview.markers.map(site => [site.id,site.layer,preview.layerNames[site.layer],site.name]), 89, row => row[2] + '/' + row[3]);
const byName = new Map();
for (const site of markers) {
  const key = canonical(site.name);
  if (!byName.has(key)) byName.set(key, []);
  byName.get(key).push(site);
}
// Only the two shared trail endpoints may reuse a name. Their positions and
// sectors must coincide even though the player can pick different map layers.
const shared = [];
for (const sites of byName.values()) {
  if (sites.length < 2) continue;
  assert.equal(sites.length, 2, 'Repeated map name: ' + sites[0].name);
  const [a,b] = sites;
  assert.deepEqual([a.sectorId,a.x,a.z], [b.sectorId,b.x,b.z], 'Different places share a name: ' + a.name);
  shared.push(sites.map(site => site.id).sort().join('/'));
}
assert.deepEqual(shared.sort(), ['cedar-saddle/ridge-hike-0','ridge-hike-3/white-comb']);

const { TREASURE_REGIONS, TREASURE_SITES, TREASURE_KINDS, TREASURE_FLIGHTS, SKY_PASSAGES,
  WILD_BIOMES, ROAMING_SPOTS, ENCOUNTER_REGIONS, TIME_SLOTS, TIME_SLOT_LABELS, CLOCKS } = game;
const regionKeys = Object.keys(TREASURE_REGIONS);
const wildKeys = Object.keys(WILD_BIOMES);
assert.equal(wildKeys.length, 7);
assert.deepEqual(Object.values(WILD_BIOMES).sort(), regionKeys.map(k => TREASURE_REGIONS[k].name).sort());
checkTable('七大生态区', regionKeys.map(key => {
  const {name, title} = TREASURE_REGIONS[key];
  return [key, wildKeys.find(k => WILD_BIOMES[k] === name), name, title];
}), 7);
checkTable('寻宝足迹', TREASURE_SITES.map(site => [site.id, TREASURE_REGIONS[site.region].name,
  site.name, TREASURE_KINDS[site.kind], String(site.fragment ?? '—')]), 42);
assert.deepEqual(Object.keys(TREASURE_FLIGHTS).sort(), SKY_PASSAGES.map(p => p.id).sort());
checkTable('御风航线', SKY_PASSAGES.map(path => {
  const flight = TREASURE_FLIGHTS[path.id];
  return [path.id, TREASURE_REGIONS[flight.region].name, flight.name, String(path.rings.length)];
}), 8);
assert.equal(new Set([...TREASURE_SITES, ...Object.values(TREASURE_FLIGHTS)].map(s => s.name)).size, 50);
const flags = ids => Object.fromEntries(ids.map(id => [id, true]));
const receipts = {
  sites: flags(TREASURE_SITES.map(site => site.id)),
  flights: flags(SKY_PASSAGES.map(path => path.id)),
  regions: flags(regionKeys),
};
assert.equal(Object.keys(receipts.sites).length, 42);
assert.equal(Object.keys(receipts.flights).length, 8);
assert.deepEqual(game.readTreasure(), {sites:{}, flights:{}, regions:{}});
const restored = game.readTreasure(JSON.parse(JSON.stringify(receipts)));
assert.deepEqual(restored, receipts, 'Lost treasure progress');
for (const key of regionKeys) {
  const status = game.treasureStatus(restored, key);
  assert.ok(status.complete && status.paid, key);
  assert.equal(status.sites.length, 6, key);
  assert.deepEqual(status.sites.flatMap(s => s.fragment ?? []).sort(), [1,2,3], key);
}

const windows = ['05:00–08:00','08:00–17:00','17:00–20:00','20:00–次日 05:00'];
assert.deepEqual(CLOCKS.map(c => c.key), TIME_SLOTS);
assert.equal(game.readClock('clear'), 'day', 'Legacy daylight key');
checkTable('野外时段', CLOCKS.map(({key,name}, i) => [key, name, TIME_SLOT_LABELS[key], windows[i]]), 4);
checkTable('野外天气', Object.entries(game.WILD_WEATHER_LABELS), 7);
for (let h = 0; h < 24; h++) {
  const slot = h < 5 || h >= 20 ? 'night' : h < 8 ? 'dawn' : h < 17 ? 'day' : 'dusk';
  assert.equal(game.timeSlotAt(new Date(2026,0,1,h)), slot, 'Time slot at hour ' + h);
}
assert.equal(ENCOUNTER_REGIONS.length, 6);
assert.equal(new Set(ROAMING_SPOTS.map(spot => spot.id)).size, 68);
assert.equal(ROAMING_SPOTS.length, 68);
// Map labels retain their original IDs. The town book and dex record the
// species actually encountered, including those from the three new regions.
assert.deepEqual([...new Set(ROAMING_SPOTS.map(spot => spot.speciesId))].sort(), originalIds);
assert.equal(game.FIELD_REGIONS.length, 9);
assert.deepEqual(game.FIELD_REGIONS.flatMap(r => r.slots.map(slot => slot.speciesId)).sort(), wildIds,
  'Field encounters must cover the full dex once');
for (const region of regions) {
  const field = game.FIELD_REGIONS.find(r => r.id === region.id);
  assert.equal(field?.name, region.name, region.id);
  assert.deepEqual(field.slots.map(slot => slot.speciesId).sort(), region.pets.map(pet => pet.id).sort(), region.id);
}
for (const sightings of [originalIds, wildIds]) {
  assert.deepEqual(game.readTownLife({sightings}).sightings, sightings);
}
const wildTable = ENCOUNTER_REGIONS.flatMap(region => region.slots.map(slot => {
  const id = slot.speciesId;
  const places = ROAMING_SPOTS.filter(spot => spot.speciesId === id);
  const hint = game.habitatHint(slot);
  const names = places.map(spot => {
    assert.equal(spot.id, spot.siteId + ':' + id);
    assert.equal(spot.regionId, region.id, spot.id);
    assert.equal(spot.hint, WILD_BIOMES[spot.biome] + ' · ' + hint, spot.id);
    assert.deepEqual(spot.slots, slot.slots, spot.id);
    assert.deepEqual(spot.skies, slot.skies, spot.id);
    const {weather} = game.weatherAt(spot.x,spot.z);
    const timeSlot = TIME_SLOTS.find(time => game.availableIn(slot, time, weather));
    assert.ok(timeSlot, 'Unreachable wildlife: ' + spot.id);
    const legacy = {speciesId:id, timeSlot, steps:1};
    assert.deepEqual(game.readTrail(legacy), legacy, 'Legacy trail: ' + spot.id);
    assert.deepEqual(game.readTrail({...legacy, weather}), {...legacy, weather}, spot.id);
    return WILD_BIOMES[spot.biome] + ' · ' + spot.placeName + '（' + spot.siteId + '）';
  });
  return [id, labels.get(id), region.name + ' ' + region.id, hint, names.join('、')];
}));
assert.deepEqual(wildTable.map(row => row[0]).sort(), originalIds, 'Every fixed-site species must appear in exactly one original region');
checkTable('野外出没地', wildTable, 51);
checkTable('双城委托入口', CITY_VISITS.map(stop =>
  [stop.id, stop.name, stop.npc.name, stop.title, stop.service, SERVICE_NAME[stop.service]]), 12);

// Compare visible menu labels and their destinations without launching React.
const menu = table('旅行行囊');
const destinations = ['TownBook', 'RegionPicker', 'TreasureJournal', 'FieldCamp', 'TrainerPanel', 'PartnerCenterModal'];
assert.equal(menu.length, destinations.length);
const buttons = [...world.matchAll(/<MenuIcon\s+name="[^"]+"\s*\/>\s*([^<{\n]+)/g)].map(m => m[1].trim());
menu.forEach(([button, title], index) => {
  assert.ok(buttons.includes(button), 'Missing travel menu button: ' + button);
  assert.ok(ui(destinations[index] + '.tsx').includes(title), 'Missing panel: ' + title);
});
const camp = ui('FieldCamp.tsx').match(/const pages\s*=\s*\{([^}]+)\}/)?.[1] ?? '';
const tabs = [
  ...Array.from(camp.matchAll(/(\w+):\s*'([^']+)'/g), m => ['巡野营地',m[1],m[2]]),
  ...Array.from(ui('PartnerCenterModal.tsx').matchAll(/'(\w+)':\s*\{\s*label:\s*'([^']+)'/g), m => ['伙伴中心',m[1],m[2]]),
];
checkTable('巡野营地与伙伴中心', tabs, 15);
for (const [file, captions] of [
  ['WildMeetHud.ts',['潜行','锁定这只精灵']], ['PetTrainingPanel.tsx',['普通研习','风铃接力']],
  ['GymChallengePanel.tsx',['最高连击','精准闪避']],
]) {
  for (const caption of captions) assert.ok(ui(file).includes(caption) && contract.includes(caption), caption);
}
assert.ok(text('web/src/app/appSave.ts').includes('mtlab.world.weather'), 'Legacy weather key');
assert.ok(text('web/src/app/gameState.ts').includes('readTreasure(parsed.treasure)'), 'Treasure save key');
assert.ok(text('web/src/world/state/rosterState.ts').includes('readTrail(source.trail)'), 'Trail save key');

const migration = process.argv.includes('--save') ? await checkSave() : undefined;
console.log(JSON.stringify({scanned, migration, retiredHits:0, contract:rows.length, entities:entities.length, species:species.length,
  seals:Object.keys(town.seals).length, citizens:people.length, indexedCitizens:table('双城居民稳定 ID').length,
  indexedMarkers:table('群岛地图快旅点').length, playtestMarkers:preview.markers.length, skyStops:game.SKY_STOPS.length, distinctPlaceNames:byName.size, sharedTrailEnds:shared.length,
  legacyDexRoundTrip:Object.keys(legacyDex.entries).length, dexRoundTrip:Object.keys(dex.entries).length, markers:markers.length, stations:stations.length,
  biomes:wildKeys.length, treasureSites:TREASURE_SITES.length, flights:SKY_PASSAGES.length,
  treasureReceipts:Object.values(restored).reduce((sum, state) => sum + Object.keys(state).length, 0),
  clockSlots:CLOCKS.length, weather:Object.keys(game.WILD_WEATHER_LABELS).length,
  wildSpecies:wildIds.length, fixedSpecies:originalIds.length, regionalSpecies:regional.length, outdoorSpots:ROAMING_SPOTS.length, menu:menu.length, tabs:tabs.length, result:'PASS'}));

// Optional browser-only storage check; use a blank offline origin and a fresh profile.
async function checkSave() {
  const { chromium } = await import('playwright-core');
  const { build } = await import('esbuild');
  const bundle = await build({
    absWorkingDir: join(root, 'web'), platform: 'browser', format: 'esm', bundle: true, write: false,
    define: { 'import.meta.env.DEV':'false', 'import.meta.env.MODE':'"production"' },
    stdin: { resolveDir: join(root, 'web/src'), contents: [
      'export * from "./app/appSave";',
      'export { getGameSnapshot, refreshGameState } from "./app/gameState";',
      'export { readExplorationCheckpoint } from "./world/state/explorationCheckpoint";',
    ].join('\n') },
  });
  const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const browser = await chromium.launch({
    executablePath: process.env.SAVE_QA_CHROMIUM ?? (existsSync(chrome) ? chrome : undefined),
    headless: true, args: ['--disable-gpu', '--disable-gpu-compositing', '--disable-webgl', '--disable-software-rasterizer'],
  });
  try {
    await verifyMigration(legacyDex, 51);
    await verifyMigration(dex, 87);
    return 'localStorage -> IndexedDB -> JSON -> IndexedDB';
  } finally {
    await browser.close();
  }

  async function verifyMigration(petDex, expectedCount) {
    const page = await browser.newPage();
    const origin = 'http://127.0.0.1:5199';
    await page.route('**/*', route => {
      if (route.request().url() === origin+'/save.js')
        return route.fulfill({ contentType:'text/javascript', body:bundle.outputFiles[0].text });
      if (route.request().url() === origin+'/')
        return route.fulfill({ contentType:'text/html', body:'<!doctype html><title>Save migration</title>' });
      return route.abort();
    });
    await page.goto(origin+'/');
    const legacy = {
      game: { townLife:town, petDex, activeCompanion:'seedbell', companions:Object.fromEntries(Object.keys(companion.species).map(id => [id,2])) },
      checkpoint: { x:-206, z:124, yaw:0, trackId:'bell-market', visitedWorld:true },
      atlas: { completed: { '1.1':true } }, quests: { counter:7 }, weather:'clear',
    };
    const result = await page.evaluate(async payload => {
      for (const [key, field] of [['game','game'], ['world.checkpoint','checkpoint'], ['progress','atlas'], ['world.quests','quests']])
        localStorage.setItem('mtlab.'+key+'.v1',JSON.stringify(payload[field]));
      localStorage.setItem('mtlab.world.weather',payload.weather);
      const api = await import('/save.js');
      await api.loadAppSave();
      api.refreshGameState();
      const state = api.getGameSnapshot();
      const exported = await api.exportAppSave();
      await api.appSave.flush({});
      await api.importAppSave(exported);
      await api.appSave.close();
      const restored = await api.appSave.load();
      const checkpoint = api.readExplorationCheckpoint();
      await api.appSave.close();
      return { format:JSON.parse(exported).format, restored, checkpoint,
        companions:state.companions, entryIds:Object.keys(state.petDex?.entries ?? {}).sort(), seals:state.townLife?.seals };
    },legacy);
    assert.equal(result.format, 'echo-isles-save');
    assert.deepEqual(result.restored, legacy);
    assert.equal(result.checkpoint.trackId, legacy.checkpoint.trackId);
    assert.deepEqual(result.companions, legacy.game.companions);
    assert.equal(result.entryIds.length, expectedCount);
    assert.deepEqual(result.entryIds, Object.keys(petDex.entries).sort());
    assert.deepEqual(result.seals, town.seals);
    await page.close();
  }
}

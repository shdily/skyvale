#!/usr/bin/env node
/**
 * Skyvale Godot Flora Mesh Extractor (Step 1 of 2).
 *
 * MIT License — Copyright (c) 2026 The Skyvale Contributors.
 * Crown, grass, and wildflower procedural mesh generators are sourced from
 * `web/src/world/render/painterly/{crowns,grass,flowers}.ts` and
 * `web/src/world/render/BotanicalFoliage.ts` (adapted from Small Magic v2.2.1,
 * MIT License, Copyright (c) 2026 Patch).
 *
 * Usage:
 *   node tools/bake_godot_flora.mjs [output_json_path]
 *   godot --headless --path godot --script ../tools/bake_godot_flora.gd -- [output_json_path]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(REPO_ROOT, 'web');
const OUT_JSON = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(REPO_ROOT, 'godot', '.flora_export_tmp.json');

const require = createRequire(path.join(WEB_DIR, 'package.json'));
const ts = require('typescript');
const THREE = require('three');

const read = (name) => fs.readFileSync(path.join(WEB_DIR, 'src/world/render', name + '.ts'), 'utf8');
function slice(src, a, b) {
  const i = src.indexOf(a);
  const j = src.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error(`Expected markers not found: ${a} .. ${b}`);
  return src.slice(i, j);
}

const crowns = read('painterly/crowns');
const botanical = read('BotanicalFoliage');
const grass = read('painterly/grass');
const flowers = read('painterly/flowers');

// Extract pure procedural limb tips (dropping trunk cylinder geometry) + crown/blade/flower builders.
const oakTips = slice(botanical, 'const limbTips: THREE.Vector3[]', 'const trunk = mergeGeometries')
  .replace(/const limb = new THREE\.CylinderGeometry[\s\S]*?(?=limbTips\.push)/, '');

const buildSrc =
  slice(crowns, 'export function createDabs', 'const shape =')
  + '\nexport function oak(compact: boolean){\n' + oakTips + '\nreturn broadleafCrown(limbTips,compact);}\n'
  + 'export function blade(segs: number){\n' + slice(grass, 'const positions: number[]', 'const blocks = meadowBlocks') + 'return geometry;}\n'
  + 'export function blooms(){\n'
  + slice(flowers, 'const sg = new', 'sg.addEventListener')
  + slice(flowers, 'const hg = new', 'const headM =')
  + 'return [sg,hg];}\n';

const transpiled = ts.transpileModule(buildSrc, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const api = {};
new Function('THREE', 'exports', transpiled)(THREE, api);
const [stem, head] = api.blooms();

const meshes = {
  oak: api.oak(false),
  oak_far: api.oak(true),
  spruce: api.spruceCrown(false, false),
  spruce_far: api.spruceCrown(true, false),
  blade_near: api.blade(3),
  blade_far: api.blade(2),
  stem,
  head,
};

const payload = {};
for (const [key, geom] of Object.entries(meshes)) {
  const attrs = Object.fromEntries(
    Object.entries(geom.attributes).map(([k, a]) => [k, Array.from(a.array)])
  );
  if (!Object.values(attrs).every((arr) => arr.every(Number.isFinite))) {
    throw new Error(`Non-finite attribute value in mesh: ${key}`);
  }
  payload[key] = { ...attrs, index: Array.from(geom.index.array) };
  console.log(`${key}: ${geom.attributes.position.count} verts, ${geom.index.count / 3} tris`);
}

fs.writeFileSync(OUT_JSON, JSON.stringify(payload));
console.log(`Wrote intermediate flora mesh payload: ${OUT_JSON}`);

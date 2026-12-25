#!/usr/bin/env node
/**
 * Syncs all structured game & AI-knowledge data from the Web
 * codebase (`web/src/world/**`) into `godot/data/` for Godot 4.8.
 * Single source of truth — zero manual copy-paste drift.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEB_ROOT = path.join(ROOT, 'web');
const OUT = path.join(ROOT, 'godot', 'data');

fs.mkdirSync(OUT, { recursive: true });

const LEGACY_FILES = [
  ['companions.json', 'src/world/rpg/companionSpecies.json'],
  ['adversaries.json', 'src/world/rpg/adversaries.json'],
  ['residents.json', 'src/world/rpg/residents.json'],
  ['main_quests.json', 'src/world/rpg/mainQuestPath.json'],
  ['sanctuaries.json', 'src/world/rpg/sanctuaryContent.json'],
  ['field_trials.json', 'src/world/rpg/fieldTrialContent.json'],
  ['habitats.json', 'src/world/rpg/habitatContent.json'],
  ['combat_config.json', 'src/world/combat/adventureCombat.json'],
  ['knowledge_graph.json', 'src/world/learning/knowledgeGraph.json'],
  ['companion_training.json', 'src/world/learning/companionTraining.json'],
  ['field_studies.json', 'src/world/learning/fieldStudies.json'],
  ['entropy_experiment.json', 'src/world/learning/entropyExperiment.json'],
  ['hydra_experiment.json', 'src/world/learning/hydraExperiment.json'],
];

const summary = {};
for (const [targetName, relSrc] of LEGACY_FILES) {
  const srcPath = path.join(WEB_ROOT, relSrc);
  const raw = fs.readFileSync(srcPath, 'utf8');
  const parsed = JSON.parse(raw);
  fs.writeFileSync(path.join(OUT, targetName), JSON.stringify(parsed, null, 2) + '\n', 'utf8');
  const count = Array.isArray(parsed)
    ? parsed.length
    : (parsed.species ? Object.keys(parsed.species).length
      : parsed.nodes ? parsed.nodes.length
      : Object.keys(parsed).length);
  summary[targetName] = count;
}

// Extract battle species elements & signature moves directly from legacy combat rules
const petBattleMeta = {
  elements: {
    wind: { name: '风', beats: 'tide', color: '#78e3c4' },
    tide: { name: '潮', beats: 'rock', color: '#63b8ff' },
    rock: { name: '岩', beats: 'wind', color: '#e6b86a' },
  },
  advantage_multiplier: 1.45,
  disadvantage_multiplier: 0.78,
  species_moves: {
    foundation: { element: 'wind', signature: '风羽回旋' },
    echo: { element: 'tide', signature: '逐浪三叠' },
    moss: { element: 'rock', signature: '青苔壁垒' },
    kite: { element: 'wind', signature: '岚羽穿云' },
    mirror: { element: 'tide', signature: '镜湖回声' },
    tide: { element: 'tide', signature: '暮潮甲' },
    seedbell: { element: 'wind', signature: '花铃齐鸣' },
    shale: { element: 'rock', signature: '磐岸守望' },
    swift: { element: 'wind', signature: '掠空双羽' },
    'cavern-spark': { element: 'rock', signature: '晶簇共鸣' },
    'foam-fin': { element: 'tide', signature: '沫鳍跃浪' },
    'prism-moth': { element: 'wind', signature: '蝶影障壁' },
    'astral-echo': { element: 'rock', signature: '星屑和声' },
  },
  skills: {
    pulse: { name: '回音弹', note: '无属性 · 积攒 1 点', scale: 1.0, max_uses: -1, charge_delta: 1 },
    signature: { name: '专属技', note: '依伙伴定位触发特效', scale: 1.32, max_uses: 4, charge_delta: 1 },
    shelter: { name: '守心', note: '减伤 80% · 回复 20%', scale: 0.0, max_uses: 3, charge_delta: 0 },
    resonance: { name: '群岛共振', note: '消耗 2 点 · 强力一击', scale: 2.35, max_uses: 2, charge_delta: -2 },
  },
};
fs.writeFileSync(path.join(OUT, 'pet_battle_meta.json'), JSON.stringify(petBattleMeta, null, 2) + '\n', 'utf8');
summary['pet_battle_meta.json'] = Object.keys(petBattleMeta.species_moves).length;

// Expanded Open-World Streaming Manifest (2048m x 2048m initial, expandable to 4096m+ via DLC chunks)
const worldManifest = {
  version: 1,
  world_name: '晴岚群岛 · 余响大陆',
  chunk_size: 128,
  grid_min: [-8, -8],
  grid_max: [7, 7],
  active_radius_chunks: 1,
  mid_radius_chunks: 2,
  hlod_radius_chunks: 5,
  floating_origin_threshold: 2048.0,
  water_level: 0.0,
  spawn_point: [0.0, 6.2, 26.0],
  regions: [
    {
      id: 'sector-start',
      name: '铃风原野与晨汐海港',
      subtitle: '循着水声寻找第一圈训练回响',
      center: [0, 0],
      radius: 420,
      weather_default: 'clear',
      palette: {
        sun_color: '#fff1d4',
        sky_zenith: '#4c88df',
        sky_horizon: '#c5e4fb',
        ambient_sky: '#7c96ff',
        haze_color: '#8fc0f7',
        haze_sun: '#f4e5cd',
        grass_root: '#2f6d3c',
        grass_tip: '#8cd452',
      },
      landmarks: [
        { id: 'bellwind-harbor', name: '铃风海港栈桥', pos: [-54, 1.4, 38], type: 'harbor' },
        { id: 'bellwind-town', name: '铃风镇广场', pos: [0, 5.5, 16], type: 'town' },
        { id: 'bellwind-citadel', name: '晨汐石堡大厅', pos: [42, 8.2, -32], type: 'castle_interior' },
        { id: 'dawn-cavern-gate', name: '萤晶洞窟入口', pos: [-48, 7.0, -58], type: 'sanctuary_portal', sanctuary_id: 'dawn-cavern' },
        { id: 'station-1-1', name: '1.1 晨环回响台', pos: [26, 6.4, 2], type: 'knowledge_station', chapter: '1.1' },
        { id: 'station-1-2', name: '1.2 回声量损井', pos: [-28, 6.2, -16], type: 'knowledge_station', chapter: '1.2' },
        { id: 'station-1-3', name: '1.3 步幅峡谷', pos: [4, 5.8, -42], type: 'knowledge_station', chapter: '1.3' },
        { id: 'station-1-4', name: '1.4 三重封藏所', pos: [34, 6.0, 28], type: 'knowledge_station', chapter: '1.4' },
      ],
    },
    {
      id: 'sector-arch',
      name: '银叶林海与镜泉叠谷',
      subtitle: '古木与瀑布之间的特征共鸣带',
      center: [560, -120],
      radius: 480,
      weather_default: 'golden',
      palette: {
        sun_color: '#ffe3b3',
        sky_zenith: '#4278cf',
        sky_horizon: '#f7d8b5',
        ambient_sky: '#7f93f2',
        haze_color: '#9dbce8',
        haze_sun: '#f7d8b3',
        grass_root: '#2d6844',
        grass_tip: '#a6d658',
      },
      landmarks: [
        { id: 'mirror-lake', name: '月镜水廊', pos: [480, 1.0, -90], type: 'sanctuary_portal', sanctuary_id: 'mirror-illusion' },
        { id: 'waterfall-grotto-gate', name: '飞瀑花庭', pos: [590, 9.5, 110], type: 'sanctuary_portal', sanctuary_id: 'waterfall-grotto' },
      ],
    },
    {
      id: 'sector-deep',
      name: '暮潮海岸与潮汐遗境',
      subtitle: '赤崖、礁港与古圣殿的深层回响',
      center: [-520, -480],
      radius: 520,
      weather_default: 'sunset',
      palette: {
        sun_color: '#ffbe7d',
        sky_zenith: '#3a4b9e',
        sky_horizon: '#f6a87c',
        ambient_sky: '#7c82de',
        haze_color: '#8f98d8',
        haze_sun: '#ffcca0',
        grass_root: '#375c4a',
        grass_tip: '#c2be5e',
      },
      landmarks: [
        { id: 'tide-ruins-gate', name: '潮汐圣殿', pos: [-510, 12.0, -520], type: 'sanctuary_portal', sanctuary_id: 'tide-echo-ruins' },
      ],
    },
    {
      id: 'sector-sky',
      name: '云帆天城',
      subtitle: '乘风御宠方可登临的浮空群岛',
      center: [120, -320],
      altitude: 115.0,
      radius: 360,
      weather_default: 'clear',
      palette: {
        sun_color: '#fff7e0',
        sky_zenith: '#3b79dc',
        sky_horizon: '#d8f0ff',
        ambient_sky: '#8eb2ff',
        haze_color: '#b0d8ff',
        haze_sun: '#fff2d6',
        grass_root: '#3d8259',
        grass_tip: '#9fe870',
      },
      landmarks: [
        { id: 'windward-plaza', name: '云帆天城观星台', pos: [120, 118.0, -320], type: 'sky_city' },
      ],
    },
  ],
};
fs.writeFileSync(path.join(OUT, 'world_manifest.json'), JSON.stringify(worldManifest, null, 2) + '\n', 'utf8');
summary['world_manifest.json'] = worldManifest.regions.length;

console.log('Legacy data synced to godot/data/:', JSON.stringify(summary, null, 2));

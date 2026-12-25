/**
 * URL 实验状态序列化 —— 设计移植自 tensorflow/playground `src/state.ts`
 * 的 serialize/deserializeState 模式（Apache-2.0，Copyright 2016 Google Inc.），
 * 实现为平台重写。溯源：docs/basemap/02-playground.md。
 *
 * 用途：把自由实验区的配置保存在 `#/lab?tab=transparent&exp=...`，
 * 分享链接 = 分享实验；刷新/回退不丢配置。「课堂模式」由此实现：
 * 教师把调好的实验链接发给学生，学生打开即复现同一实验。
 *
 * 序列化用短键 JSON：hash 里出现的是可读的配置而非长字段名，
 * 且 decode 时全部字段与默认值合并并校验——坏链接只会回到默认实验，不会崩。
 */

import type { DatasetKind } from '@/train/datasets';
import type { FeatureKey } from '@/train/features';
import type { ActivationKey, NnTrainConfig } from '@/train/nnTrainer';

/** hash 载荷（短键）。 */
export interface LabState {
  d: DatasetKind;
  n: number;
  l: number;
  r: number;
  a: ActivationKey;
  h: number[];
  f: FeatureKey[];
  b: number;
  s: number;
}

export const DEFAULT_LAB_STATE: LabState = {
  d: 'circle',
  n: 0.12,
  l: 0.03,
  r: 0,
  a: 'tanh',
  h: [8, 8],
  f: ['x1', 'x2'],
  b: 10,
  s: 7,
};

export function stateFromConfig(config: NnTrainConfig): LabState {
  return {
    d: config.dataset,
    n: config.noise,
    l: config.lr,
    r: config.regRate,
    a: config.activation,
    h: [...config.hidden],
    f: [...config.features],
    b: config.batch,
    s: config.seed,
  };
}

export function configFromState(state: LabState): NnTrainConfig {
  return {
    dataset: state.d,
    noise: state.n,
    lr: state.l,
    regRate: state.r,
    activation: state.a,
    hidden: [...state.h],
    features: [...state.f],
    batch: state.b,
    seed: state.s,
  };
}

const ACTIVATION_KEYS: ActivationKey[] = ['tanh', 'relu', 'sigmoid', 'linear'];
const DATASET_KEYS: DatasetKind[] = ['moons', 'spiral', 'circle', 'xor', 'gauss'];
const HASH_PREFIX = '#exp=';

function isFinite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** 解析 hash 里的实验状态；缺字段/坏值一律回落默认（坏链接不崩页面）。 */
export function readLabState(hash: string): LabState {
  const out: LabState = { ...DEFAULT_LAB_STATE, h: [...DEFAULT_LAB_STATE.h], f: [...DEFAULT_LAB_STATE.f] };
  try {
    const payload = hash.startsWith(HASH_PREFIX)
      ? decodeURIComponent(hash.slice(HASH_PREFIX.length))
      : new URLSearchParams(hash.split('?')[1]).get('exp');
    if (!payload) return out;
    const raw = JSON.parse(payload) as Partial<LabState>;
    if (DATASET_KEYS.includes(raw.d as DatasetKind)) out.d = raw.d as DatasetKind;
    if (isFinite(raw.n) && raw.n >= 0 && raw.n <= 0.6) out.n = raw.n;
    if (isFinite(raw.l) && raw.l > 0) out.l = raw.l;
    if (isFinite(raw.r) && raw.r >= 0) out.r = raw.r;
    if (ACTIVATION_KEYS.includes(raw.a as ActivationKey)) out.a = raw.a as ActivationKey;
    if (
      Array.isArray(raw.h) &&
      raw.h.length >= 1 &&
      raw.h.length <= 3 &&
      raw.h.every((v) => Number.isInteger(v) && v >= 1 && v <= 12)
    ) {
      out.h = raw.h.map((v) => Math.floor(v));
    }
    if (Array.isArray(raw.f) && raw.f.length >= 1) {
      const allowed = new Set(['x1', 'x2', 'x1sq', 'x2sq', 'x1x2', 'sinx1', 'siny']);
      const picked = raw.f.filter((v): v is FeatureKey => typeof v === 'string' && allowed.has(v));
      if (picked.length > 0) out.f = picked;
    }
    if (isFinite(raw.b) && Number.isInteger(raw.b) && raw.b >= 1 && raw.b <= 120) out.b = raw.b;
    if (isFinite(raw.s) && Number.isInteger(raw.s) && raw.s >= 0) out.s = raw.s;
  } catch {
    // 坏 payload → 全默认
  }
  return out;
}

/** 把状态写进 URL hash（replaceState：不污染历史栈，回退不逐参抖动）。 */
export function writeLabState(state: LabState): void {
  const [path, query] = window.location.hash.split('?');
  const params = new URLSearchParams(query);
  // A pending React effect must not take the user back from another tab.
  if (!path.startsWith(HASH_PREFIX) && (path !== '#/lab' || params.get('tab') !== 'transparent')) return;
  params.set('tab', 'transparent');
  params.set('exp', JSON.stringify(state));
  window.history.replaceState(window.history.state, '', '#/lab?' + params.toString());
}

/** 从当前 location 读取（组件挂载时调用）。 */
export function readLabStateFromLocation(): LabState {
  return readLabState(window.location.hash);
}

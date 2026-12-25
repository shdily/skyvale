/**
 * 特征工程面板 —— 移植自 tensorflow/playground 的 INPUTS 表
 * （Apache 2.0，基座架构/playground/src/playground.ts L60-73）。
 *
 * 教学定位：这是「手工特征 vs 自动学特征」的实验台。
 *   圆环数据 + 只开线性特征 = 永远训不动；
 *   勾上 X₁²、X₂² 秒收敛 —— 引出 2.2 章「CNN 就是在自动学这些特征」。
 *
 * 网络输入维度 = 勾选的特征数；数据点不重建，只是被变换。
 */

export type FeatureKey = 'x1' | 'x2' | 'x1sq' | 'x2sq' | 'x1x2' | 'sinx1' | 'siny';

export interface InputFeature {
  key: FeatureKey;
  /** 界面上的显示名（下标风格，与 playground 一致）。 */
  label: string;
  /** 输入维度 = 1 的一行解释（? 知识卡与 hint 用）。 */
  hint: string;
  f: (x: number, y: number) => number;
}

export const INPUT_FEATURES: InputFeature[] = [
  { key: 'x1', label: 'X₁', hint: '横坐标本身：线性特征', f: (x) => x },
  { key: 'x2', label: 'X₂', hint: '纵坐标本身：线性特征', f: (_x, y) => y },
  { key: 'x1sq', label: 'X₁²', hint: '到 y 轴距离的度量，解圆环的关键', f: (x) => x * x },
  { key: 'x2sq', label: 'X₂²', hint: '到 x 轴距离的度量，解圆环的关键', f: (_x, y) => y * y },
  { key: 'x1x2', label: 'X₁X₂', hint: '象限符号，解 XOR 的关键', f: (x, y) => x * y },
  { key: 'sinx1', label: 'sin(X₁)', hint: '周期特征', f: (x) => Math.sin(x) },
  { key: 'siny', label: 'sin(X₂)', hint: '周期特征', f: (_x, y) => Math.sin(y) },
];

const BY_KEY = new Map(INPUT_FEATURES.map((feature) => [feature.key, feature]));

/** 把一个 2D 点按勾选特征变换成网络输入向量。 */
export function transformPoint(point: [number, number], keys: FeatureKey[]): number[] {
  const [x, y] = point;
  return keys.map((key) => {
    const feature = BY_KEY.get(key);
    return feature ? feature.f(x, y) : 0;
  });
}

/** 批量变换（训练集 / 边界网格共用同一实现）。 */
export function transformPoints(points: number[][], keys: FeatureKey[]): number[][] {
  if (keys.length === 0) {
    throw new Error('至少保留一个输入特征');
  }
  return points.map((point) => transformPoint([point[0], point[1]], keys));
}

export function isFeatureKey(value: string): value is FeatureKey {
  return BY_KEY.has(value as FeatureKey);
}

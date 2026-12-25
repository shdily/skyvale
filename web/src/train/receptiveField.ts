/**
 * 感受野双向映射 —— 移植自 poloclub/cnn-explainer
 * `src/detail-view/DetailviewUtils.js` 的 `generateOutputMappings`
 * （MIT，Copyright 2020 Polo Club of Data Science）。溯源：docs/basemap/03-cnn-explainer.md。
 *
 * 两张 O(1) 查询表（cnn-explainer 的核心交互资产）：
 *   receptive[输出格] = 参与该输出计算的输入格（感受野）；
 *   projective[输入格] = 受该输入影响的全部输出格（投射野）。
 * 有了这两张表，「点输出 → 高亮输入窗」与「点输入 → 反查输出」都是一次 Map 查询。
 *
 * 与原版一致：窗口越界（padding 挖空的部分）不进映射表；
 * 与平台 conv.ts 的差异：conv.ts 补了 padding 数学，这里只维护索引关系。
 */

export interface FieldMaps {
  /** key = `${r},${c}`（输出层坐标）→ 输入层坐标数组。 */
  receptive: Map<string, string[]>;
  /** key = `${r},${c}`（输入层坐标）→ 输出层坐标数组。 */
  projective: Map<string, string[]>;
  /** 输出层尺寸（便于渲染器画格）。 */
  outputSize: number;
}

function key(r: number, c: number): string {
  return `${r},${c}`;
}

/** 给定卷积几何参数，构建双向映射表。 */
export function buildFieldMaps(
  inputSize: number,
  kernelSize: number,
  stride: number,
  padding = 0,
): FieldMaps {
  if (kernelSize <= 0 || stride <= 0 || inputSize <= 0) {
    throw new Error('尺寸/核/步长必须为正');
  }
  const outSize = Math.floor((inputSize + 2 * padding - kernelSize) / stride) + 1;
  if (outSize <= 0) throw new Error('参数下输出为空，检查 kernel/stride/padding');

  const receptive = new Map<string, string[]>();
  const projective = new Map<string, string[]>();

  for (let or_ = 0; or_ < outSize; or_ += 1) {
    for (let oc = 0; oc < outSize; oc += 1) {
      const cells: string[] = [];
      for (let dr = 0; dr < kernelSize; dr += 1) {
        for (let dc = 0; dc < kernelSize; dc += 1) {
          const ir = or_ * stride - padding + dr;
          const ic = oc * stride - padding + dc;
          if (ir < 0 || ir >= inputSize || ic < 0 || ic >= inputSize) continue; // padding 区不算
          const k = key(ir, ic);
          cells.push(k);
          if (!projective.has(k)) projective.set(k, []);
          projective.get(k)!.push(key(or_, oc));
        }
      }
      receptive.set(key(or_, oc), cells);
    }
  }
  return { receptive, projective, outputSize: outSize };
}

/** 感受野：这个输出格「看得见」哪些输入格。 */
export function receptiveFieldOf(maps: FieldMaps, outRow: number, outCol: number): string[] {
  return maps.receptive.get(key(outRow, outCol)) ?? [];
}

/** 投射野：这个输入格影响哪些输出格。 */
export function projectiveFieldOf(maps: FieldMaps, inRow: number, inCol: number): string[] {
  return maps.projective.get(key(inRow, inCol)) ?? [];
}

/** 自检：4×4 输入、3×3 核、stride 1、无 padding —— 输出 2×2。 */
export function receptiveSelfTest(): boolean {
  const maps = buildFieldMaps(4, 3, 1, 0);
  const okSize = maps.outputSize === 2;
  const okCenter = receptiveFieldOf(maps, 0, 0).length === 9; // 角落输出看到 9 个输入
  const corner = projectiveFieldOf(maps, 0, 0).length === 1; // 输入角只影响 1 个输出
  const center = projectiveFieldOf(maps, 1, 1).length === 4; // 中心输入影响全部 4 个输出
  const mapsP = buildFieldMaps(4, 3, 1, 1); // SAME：输出 4×4
  const okPad = mapsP.outputSize === 4 && projectiveFieldOf(mapsP, 0, 0).length === 4;
  return okSize && okCenter && corner && center && okPad;
}

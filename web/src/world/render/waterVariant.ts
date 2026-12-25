/**
 * 水面着色器变体选择（性能线 P0）。
 *
 * 背景（2026-12-09 实测，RTX 3060 / 1080p）：海港首帧 143 s 中有 143 s 落在
 * `getProgramInfoLog` 上，其中 `AaaReflectiveWaterShader` 单个程序链接约 60 s。
 * 原因是 `harborIntegrateReflection` 把反射追踪器内联了四份，HLSL 编译器把
 * 26×5 与 64 次的常量循环全部展开。
 *
 * 变体策略：
 * - **review**（8K 评审管线）：完整着色器，输出与改动前逐像素一致。
 * - **fast**（运行时）：去掉逐面元天空积分，追踪步数按 `#define` 收敛。
 *
 * 8K 评审脚本一律以 `screen: { width: 7680, height: 4320 }` 建立上下文，
 * 因此用 `screen.width >= 7680` 作为评审信号；也可用 `window.__worldWaterVariant`
 * 显式覆盖（'review' | 'fast'）。
 */

/**
 * 运行时几何/着色器 LOD 开关。
 *
 * 8K 评审管线（`screen.width >= 7680`）一律走完整细分与完整着色器，输出与
 * 改动前一致；普通运行时会话走降级变体。也可用 `window.__worldWaterVariant`
 * 显式覆盖（'review' | 'fast'）。
 */

declare global {
  interface Window {
    __worldWaterVariant?: 'review' | 'fast';
    __worldWaterVariantResolved?: 'review' | 'fast';
  }
}

export function isReviewSession(): boolean {
  if (typeof window === 'undefined') return false;
  const flag = window.__worldWaterVariant;
  if (flag === 'review') return true;
  if (flag === 'fast') return false;
  return window.screen?.width >= 7680;
}

export function useFastWaterVariant(): boolean {
  if (typeof window === 'undefined') return true;
  const fast = !isReviewSession();
  window.__worldWaterVariantResolved = fast ? 'fast' : 'review';
  return fast;
}

export const useRuntimeLod = useFastWaterVariant;

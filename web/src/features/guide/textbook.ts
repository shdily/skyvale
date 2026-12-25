/**
 * Textbook 引导系统 —— 接口与高亮机制移植自 poloclub/transformer-explainer
 * 的 `textbookPages.ts` / `textbook.ts`（MIT，Copyright 2022 Polo Club of Data
 * Science，本地仓库基座架构/transformer-explainer）。溯源：
 * docs/basemap/04-transformer-explainer.md。
 *
 * 核心思想（原样保留）：每一页是一个
 *   { id, title, content, on(), out(), complete() }
 * —— `on` 进入页面时把 UI 高亮/联动到正确状态，`out` 离开时清理，
 * 翻页与界面状态**双向联动**：讲解文字是遥控器，而不是旁白。
 *
 * 与原版差异：高亮用 `data-guide-active` 属性 + CSS 实现（原版直接操作 style），
 * 便于平台用统一 token 做明暗双主题；控制器抽成与 React 解耦的 `Textbook` 类。
 */

const ACTIVE_ATTR = 'data-guide-active';

export interface TextbookPage {
  id: string;
  title: string;
  /** 段落文本，空行分段。 */
  content: string;
  /** 进入该页：高亮目标元素、更新联动状态。 */
  on?: () => void;
  /** 离开该页：必须清理 on 造成的副作用。 */
  out?: () => void;
  /** 该页的教学任务是否完成（用于进度圆点的 ✓）。 */
  complete?: () => boolean;
}

export class Textbook {
  readonly pages: readonly TextbookPage[];
  index = -1;

  private listeners = new Set<() => void>();

  constructor(pages: TextbookPage[]) {
    this.pages = pages;
  }

  get current(): TextbookPage | null {
    return this.index >= 0 ? (this.pages[this.index] ?? null) : null;
  }

  get finished(): boolean {
    return this.index === this.pages.length - 1;
  }

  goto(target: number): void {
    const next = Math.max(0, Math.min(target, this.pages.length - 1));
    if (next === this.index) return;
    this.current?.out?.();
    this.index = next;
    this.pages[next].on?.();
    this.emit();
  }

  next(): void {
    if (this.index < this.pages.length - 1) this.goto(this.index + 1);
  }

  prev(): void {
    if (this.index > 0) this.goto(this.index - 1);
  }

  /** 卸载时调用：清理当前页副作用与全部高亮。 */
  dispose(): void {
    this.current?.out?.();
    this.index = -1;
    clearGuideHighlights();
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

/** 给选择器命中的元素挂上高亮属性（CSS 侧统一样式，主题自动适配）。 */
export function highlightTargets(selector: string): void {
  for (const el of document.querySelectorAll(selector)) {
    el.setAttribute(ACTIVE_ATTR, '');
  }
}

/** 清掉选择器命中的元素的高亮属性（页面 out() 用）。 */
export function unhighlightTargets(selector: string): void {
  for (const el of document.querySelectorAll(selector)) {
    el.removeAttribute(ACTIVE_ATTR);
  }
}

/** 清除全页高亮（播放器卸载兜底）。 */
export function clearGuideHighlights(): void {
  for (const el of document.querySelectorAll(`[${ACTIVE_ATTR}]`)) {
    el.removeAttribute(ACTIVE_ATTR);
  }
}

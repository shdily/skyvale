import type { Scene3DManager } from '@/scene3d/manager/Scene3DManager';
import type { DeviceStartup } from './devicePerfEntry';
import { DeviceStats } from './devicePerfStats';
import { observeMenuReleases } from './menuTaps';
import './devicePerf.css';

const filename = 'skyvale-device-perf.json';
const number = (value: number | null) => value === null ? '—' : String(value);
const millis = (ms: number | null) => ms === null ? '—' : ms + ' ms';
const seconds = (ms: number | null) => ms === null ? '—' : (ms / 1000).toFixed(2) + ' 秒';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, label = '') {
  const node = document.createElement(tag);
  node.textContent = label;
  parent.appendChild(node);
  return node;
}

function button(parent: HTMLElement, title: string, action: () => void) {
  const control = element('button', parent, title);
  control.type = 'button';
  control.onclick = action;
  return control;
}

function row(parent: HTMLElement, title: string) {
  const line = element('div', parent);
  element('span', line, title);
  return element('b', line);
}

async function exportLocal(json: string) {
  const blob = new Blob([json], { type: 'application/json' });
  if (typeof File === 'function' && navigator.share && navigator.canShare) {
    const files = [new File([blob], filename, { type: blob.type })];
    try {
      if (navigator.canShare({ files })) {
        await navigator.share({ files });
        return '已交给系统分享';
      }
    } catch (error) {
      // A host-provided DOMException can come from another realm.
      if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') return '已取消';
      // Some WebKit hosts expose sharing but reject file attachments.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = element('a', document.body);
  a.download = filename;
  a.href = url;
  try { a.click(); } finally {
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  return '已请求保存 JSON';
}

export function mountDevicePerf(manager: Scene3DManager, startup: DeviceStartup, expanded: boolean, close: VoidFunction) {
  const canvas = manager.renderer.domElement;
  const stats = new DeviceStats(manager, startup);
  const host = element('aside', document.body);
  host.className = 'device-perf';
  host.setAttribute('aria-label', '实机性能诊断');
  const key = button(host, '性能诊断', () => show(true));
  key.setAttribute('aria-label', '展开实机性能诊断');
  const panel = element('section', host);
  const header = element('header', panel);
  element('strong', header, '实机诊断');
  const state = element('span', header);
  button(header, '收起', () => show(false));
  const body = element('article', panel);
  const timing = row(body, '启动至可操作');
  const progress = row(body, '存档读取 / 世界准备');
  const frames = row(body, '活动帧率 / 平均帧耗');
  const worst = row(body, '近 240 帧 P95 / 全程最慢');
  const slow = row(body, '≥50 / ≥100 毫秒');
  const taps = row(body, '菜单触控次数 / ≥50 毫秒');
  const delay = row(body, '排队 / 松手到下一帧 P95');
  const streak = row(body, '最长连续慢帧');
  const resting = row(body, '节电帧率 / 平均帧耗');
  const cpu = row(body, '提交耗时 / 峰值');
  const queue = row(body, '排队 / 阻塞');
  const peak = row(body, '队列峰值 / 阻塞峰值');
  const drawn = row(body, '绘制 / 三角形');
  const memory = row(body, '几何 / 纹理 / 程序');
  const heap = row(body, '脚本堆内存');
  const surface = row(body, '画布 / 可见物件');
  const losses = row(body, '图形上下文丢失');
  const stages = element('p', body);
  element('p', body, '按世界提交间隔计时，静止节电另计。慢帧从 50 毫秒起算。菜单触控次数为全程累计，延迟 P95 取最近 240 次有效轻点，计至下一次绘制回调，不含屏幕显示时间。导出仅含本次诊断数值和场景类别。');
  const footer = element('footer', panel);
  const status = element('span', footer);
  status.setAttribute('role', 'status');
  const save = button(footer, '导出 JSON', () => {
    save.disabled = true;
    const data = JSON.stringify(stats.report(), null, 2);
    stats.interrupt();
    void exportLocal(data).then(result => { status.textContent = result; }, () => {
      status.textContent = '导出失败，请重试';
    }).finally(() => { stats.interrupt(); save.disabled = false; });
  });
  button(footer, '结束', close);

  const paint = () => {
    if (document.hidden) return;
    if (!expanded) {
      stats.resources();
      const last = startup.steps.at(-1);
      const label = startup.readyMs === undefined ? '诊断 · ' + (last?.percent ?? 0) + '%' : '诊断中';
      if (key.textContent !== label) key.textContent = label;
      return;
    }
    const report = stats.report();
    const { active, stream, memory: mem, submission, display, startup: start } = report;
    const labels: Record<string, string> = { active: '活动中', resting: '静止节电', loading: '启动中', waiting: '等待画面' };
    state.textContent = labels[report.state];
    timing.textContent = start.readyMs === null ? '已用 ' + seconds(report.pageElapsedMs) : seconds(start.readyMs);
    const saveTime = start.mainMs === null || start.saveMs === null ? null : start.saveMs - start.mainMs;
    const worldTime = start.worldMs === null || start.preparedMs === null ? null : start.preparedMs - start.worldMs;
    progress.textContent = seconds(saveTime) + ' / ' + seconds(worldTime);
    frames.textContent = number(active.fps) + ' FPS / ' + millis(active.meanMs);
    worst.textContent = millis(active.recentP95Ms) + ' / ' + millis(active.worstMs);
    slow.textContent = active.atLeast50Ms + ' / ' + active.atLeast100Ms + ' 帧';
    taps.textContent = report.menuTouches.count + ' / ' + report.menuTouches.atLeast50Ms;
    delay.textContent = millis(report.menuTouches.recentQueueP95Ms) + ' / ' + millis(report.menuTouches.recentFrameP95Ms);
    streak.textContent = active.longestSlowRun + ' 帧 · ' + millis(active.longestSlowRunMs);
    resting.textContent = number(report.resting.fps) + ' FPS / ' + millis(report.resting.meanMs);
    cpu.textContent = millis(submission.cpuMs) + ' / ' + millis(submission.peakCpuMs);
    queue.textContent = stream.queued + ' / ' + stream.blocking;
    peak.textContent = stream.peakQueued + ' / ' + stream.peakBlocking;
    drawn.textContent = submission.calls + ' / ' + submission.triangles;
    memory.textContent = mem.geometries + ' / ' + mem.textures + ' / ' + mem.programs;
    heap.textContent = mem.jsHeapMiB === null ? '浏览器未提供' : mem.jsHeapMiB + ' MiB';
    surface.textContent = display.width + '×' + display.height + ' / ' + number(report.visible);
    losses.textContent = String(report.contextLosses);
    stages.textContent = '启动节点（页面开始计时） 渲染器 ' + seconds(start.managerMs) + ' · ' +
      start.steps.map(s => s.percent + '% ' + seconds(s.atMs)).join(' · ');
  };
  function show(value: boolean) {
    expanded = value;
    key.hidden = value;
    panel.hidden = !value;
    paint();
  }
  function interrupt() { stats.cancelTaps(); stats.interrupt(); }
  function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !expanded) return;
    event.preventDefault();
    event.stopPropagation();
    show(false);
    key.focus({ preventScroll: true });
  }
  function contain(event: Event) { event.stopPropagation(); }
  show(expanded);
  const stopTaps = observeMenuReleases(stats.menuTap);
  const timer = window.setInterval(paint, 1000);
  host.addEventListener('keydown', escape);
  for (const type of ['pointerdown', 'pointerup', 'click', 'wheel']) host.addEventListener(type, contain);
  document.addEventListener('visibilitychange', interrupt);
  window.addEventListener('pagehide', interrupt);
  window.addEventListener('pageshow', interrupt);
  canvas.addEventListener('webglcontextlost', stats.lost);
  canvas.addEventListener('webglcontextrestored', interrupt);
  return () => {
    stopTaps();
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', interrupt);
    window.removeEventListener('pagehide', interrupt);
    window.removeEventListener('pageshow', interrupt);
    canvas.removeEventListener('webglcontextlost', stats.lost);
    canvas.removeEventListener('webglcontextrestored', interrupt);
    host.remove();
    stats.dispose();
  };
}

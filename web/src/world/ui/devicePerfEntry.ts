import type { Scene3DManager } from '@/scene3d/manager/Scene3DManager';

export interface DeviceStartup {
  managerMs: number;
  steps: { percent: number; atMs: number; queued: number; blocking: number }[];
  readyMs?: number;
}

const switches = new WeakMap<Scene3DManager, () => void>();

export function devicePerfRequested() {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).get('devicePerf') === '1';
}

export function toggleDevicePerf(manager: Scene3DManager) {
  switches.get(manager)?.();
}

/** Only startup milestones are retained before activation. No observers,
 * timers, UI or sampling module are installed for ordinary sessions. */
export function beginDevicePerf(manager: Scene3DManager, notify?: (visible: boolean) => void) {
  const startup: DeviceStartup = { managerMs: performance.now(), steps: [] };
  let generation = 0, enabled = false, disposed = false;
  let release: VoidFunction | undefined;
  function close() {
    generation++;
    release?.();
    release = undefined;
    enabled = false;
    if (!disposed) notify?.(false);
  }
  function open(expanded: boolean) {
    const token = ++generation;
    enabled = true;
    notify?.(true);
    void import('./devicePerf').then(({ mountDevicePerf }) => {
      if (token === generation && !disposed) release = mountDevicePerf(manager, startup, expanded, close);
    }).catch(() => {
      if (token !== generation || disposed) return;
      close();
      console.warn('暂时无法打开性能诊断，请检查连接后重试。');
    });
  }
  switches.set(manager, () => enabled ? close() : open(true));
  if (devicePerfRequested()) open(false);
  return {
    progress(percent: number) {
      if (disposed || startup.readyMs !== undefined || !Number.isFinite(percent) ||
          percent < 0 || percent > 100 || startup.steps.at(-1)?.percent === percent ||
          startup.steps.length >= 32) return;
      startup.steps.push({ percent, atMs: performance.now(),
        queued: manager.stream.pendingCount, blocking: manager.stream.blockingCount });
    },
    ready() { startup.readyMs ??= performance.now(); },
    dispose() {
      disposed = true;
      switches.delete(manager);
      close();
    },
  };
}

/** Loading only. The live world uses its renderer's frame queue once ready. */
type WorldBuild = Generator<void | VoidFunction, void | VoidFunction, void>;
type Resource = { dispose(): void };

/** Keep new resources reachable until the complete scene takes ownership. */
export class StartupResources {
  private owned: Resource[] = [];
  private fullRelease?: VoidFunction;

  keep(...objects: Resource[]): void {
    this.owned.push(...objects);
  }

  // Small loading steps yield without replacing startWorld's cancellation
  // callback. Redirect that callback immediately when the scene takes over,
  // including when the last worker already finished and no paint is needed.
  cancellationHandler(partial: VoidFunction): VoidFunction {
    return () => (this.fullRelease ?? partial)();
  }

  transfer(release: VoidFunction) {
    this.fullRelease = release;
    this.owned.length = 0;
  }

  dispose() {
    // Account for resources released by a cancelled nested builder first.
    // A failing disposer must not strand the rest of the landscape.
    while (this.owned.length) {
      try { this.owned.pop()!.dispose(); }
      catch (error) { console.error('Scene cleanup failed', error); }
    }
  }
}

/** A void yield is a cheap opportunity for input/painting. A function yield
 * replaces teardown and requests a full paint (e.g. for a worker handoff).
 * Only the final return hands the scene to gameplay. The outer generator
 * forwards return() into any partially assembled nested mesh builder. */
export function startWorld(build: () => WorldBuild, onError: (error: Error) => void) {
  const steps = build();
  let frame = 0;
  let release: void | VoidFunction;
  let closed = false;
  let finished = false;
  const channel = new MessageChannel();
  function disconnect() {
    channel.port1.onmessage = null;
    channel.port1.close();
    channel.port2.close();
    cancelAnimationFrame(frame);
  }
  function stop() {
    if (closed) return;
    closed = true;
    if (!finished) disconnect();
    try {
      if (!finished) steps.return();
    } finally {
      release?.();
      release = undefined;
    }
  }
  function afterPaint() {
    frame = requestAnimationFrame(() => {
      if (!closed) frame = requestAnimationFrame(advance);
    });
  }
  function advance() {
    if (closed || finished) return;
    const deadline = performance.now() + 1.15;
    try {
      // The count bound also handles privacy-rounded clocks. Avoid a timer
      // clamp or an entire display refresh per small group of vertices.
      for (let n = 0; n < 512; n++) {
        const step = steps.next();
        if (step.done) {
          release = step.value;
          finished = true;
          disconnect();
          return;
        }
        if (step.value) {
          release = step.value;
          afterPaint();
          return;
        }
        if (performance.now() >= deadline) break;
      }
      channel.port2.postMessage(0);
    } catch (cause) {
      try { stop(); }
      finally { onError(cause instanceof Error ? cause : new Error(String(cause))); }
    }
  }
  channel.port1.onmessage = advance;
  afterPaint();
  return stop;
}

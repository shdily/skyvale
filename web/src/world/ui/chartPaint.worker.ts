import { W, H, paintTerrain, type ReliefInput } from './chartPaint';
import { paintBackground, readBands } from './chartLayers';

const SLICE_MS = 7;

function* draw(input: ReliefInput) {
  // Request a read-optimised 2D backing store. No GPU bitmap handoff or
  // texture uploads from decorative sheets are needed in this worker.
  let ctx: OffscreenCanvasRenderingContext2D | null = null;
  try {
    if (typeof OffscreenCanvas !== 'undefined' && typeof Path2D !== 'undefined') {
      ctx = new OffscreenCanvas(W,H).getContext('2d',{willReadFrequently:true});
    }
  } catch { /* Some engines expose the constructor but no 2D context. */ }
  if (!ctx) return yield* paintTerrain(input);
  yield;
  yield* paintBackground(ctx,input);
  return yield* readBands(ctx);
}

self.onmessage = ({data}:MessageEvent<ReliefInput>) => {
  const steps = draw(data);
  // A task boundary on every slice, even if the artwork is already cached.
  // MessageChannel avoids the cumulative delay of nested zero-timeout timers.
  const turns = new MessageChannel();
  const advance = () => {
    const deadline = performance.now()+SLICE_MS;
    try {
      do {
        const result = steps.next();
        if (result.done) {
          const pass = result.value;
          const transfer = (Array.isArray(pass)?pass:pass.bands).map(span=>span.buffer);
          if (!Array.isArray(pass)) transfer.push(pass.texture.buffer);
          self.postMessage(pass,{transfer});
          turns.port1.close();
          turns.port2.close();
          return;
        }
      } while (performance.now()<deadline);
      turns.port2.postMessage(0);
    } catch {
      turns.port1.close();
      turns.port2.close();
      // The caller can still redraw the exact same layers without a worker.
      self.postMessage(null);
    }
  };
  turns.port1.onmessage = advance;
  advance();
};

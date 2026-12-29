import { W, H, type ReliefInput } from './chartPaint';
import { paintBackground, readBands } from './chartLayers';

const SLICE_MS = 7;

function* draw(input: ReliefInput) {
  // Request a read-optimised 2D backing store. No GPU bitmap handoff or
  // texture uploads from decorative sheets are needed in this worker.
  const canvas = new OffscreenCanvas(W,H);
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  if (!ctx) throw new Error('No background canvas');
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
          const bands = result.value;
          self.postMessage(bands,{transfer:bands.map(span=>span.buffer)});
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

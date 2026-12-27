import { paintRelief, W, H, type ReliefInput } from './chartPaint';

self.onmessage = ({data}: MessageEvent<ReliefInput>) => {
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('No background canvas');
  for (const _ of paintRelief(ctx, data)) { /* Run the whole job off-thread. */ }
  // A GPU-backed ImageBitmap forced a synchronous readback on the
  // gameplay thread when it was copied into the CPU-backed chart.
  const pixels = ctx.getImageData(0, 0, W, H).data;
  self.postMessage(pixels, {transfer: [pixels.buffer]});
};

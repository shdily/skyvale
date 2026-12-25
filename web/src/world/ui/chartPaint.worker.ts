import { paintRelief, W, H, type ReliefInput } from './chartPaint';

self.onmessage = ({data}: MessageEvent<ReliefInput>) => {
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No background canvas');
  paintRelief(ctx, data);
  const bitmap = canvas.transferToImageBitmap();
  self.postMessage(bitmap, {transfer: [bitmap]});
};

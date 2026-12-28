import { FrameStream } from '../../scene3d/manager/FrameStream';
import { chartArtUrls, loadChartArt, paintChartArtSteps } from './chartLandmarks';
import { paintPaths, writeBands, type ChartPixels } from './chartLayers';
import { continentSurface } from '../render/painterly/ground';
import { WATER_LEVEL } from '../render/waterSurface';
import { paintRelief, W, H, type ReliefInput } from './chartPaint';
export { chartX, chartY } from './chartPaint';

let chart: Promise<HTMLCanvasElement> | undefined;
let chartSource: ArrayBufferView | undefined;
const ink = new FrameStream();

function paintInFrames(steps: Generator<void,void>) {
  return new Promise<void>((resolve,reject) => {
    ink.enqueue(()=>{
      try {
        if (!steps.next().done) return 'more';
        resolve();
      } catch (error) { reject(error); }
      return 'done';
    });
  });
}

/** Keep the usable background independent of late optional WebP sheets.
 * The worker owns the route and landmark brushwork. Returning CPU pixels
 * avoids a synchronous GPU bitmap readback on the gameplay thread. */
function workerChart(ctx:CanvasRenderingContext2D, input:ReliefInput) {
  return new Promise<void>((resolve,reject) => {
    const urls = chartArtUrls();
    const worker = new Worker(new URL('./chartPaint.worker.ts',import.meta.url), {type:'module'});
    let closed = false, visible = false;
    let pending = Promise.resolve();
    const stop = (error?:unknown) => {
      if (closed) return;
      closed = true;
      worker.terminate();
      if (!visible) reject(error ?? new Error('No relief pixels'));
    };
    worker.onmessage = ({data}:MessageEvent<ChartPixels>) => {
      pending = pending.then(async () => {
        if (closed) return;
        if (data.pixels) {
          await paintInFrames(writeBands(ctx,data.pixels));
          visible = true;
          resolve();
        }
        if (data.final) stop();
      }).catch(stop);
    };
    worker.onerror = event => { event.preventDefault(); stop(event.message); };
    worker.onmessageerror = stop;
    // Clone the data, never transfer the live WebGL terrain buffer.
    try { worker.postMessage({input,urls}); } catch (error) { stop(error); }
  });
}

async function makeChart(input: ReliefInput) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d',{willReadFrequently:true})!;
  try {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' ||
        typeof createImageBitmap === 'undefined') throw new Error('No worker canvas');
    await workerChart(ctx,input);
  } catch {
    const art = loadChartArt();
    ctx.save();
    try { await paintInFrames(paintRelief(ctx,input)); }
    finally { ctx.restore(); }
    await paintInFrames(paintPaths(ctx));
    void art.then(sheets=>paintInFrames(paintChartArtSteps(ctx,sheets)));
  }
  return canvas;
}

export function prepareTravelChart(source?: ReliefInput) {
  const image = continentSurface.landData.value?.image;
  if (!image && !source) return;
  const data = source?.data ?? image!.data as Uint8Array;
  if (!chart || chartSource !== data) {
    const {x:origin, y:width, z:depth} = continentSurface.landMap.value;
    chart = makeChart(source ?? {data, cols:image!.width, rows:image!.height, origin, width, depth, water:WATER_LEVEL});
    chartSource = data;
    const pending = chart;
    // A failed speculative paint must not poison future map visits.
    void pending.catch(() => {
      if (chart === pending) { chart = undefined; chartSource = undefined; }
    });
  }
  return chart;
}

export async function drawTravelChart(canvas: HTMLCanvasElement, source?: ReliefInput) {
  const result = await prepareTravelChart(source);
  if (!result || !canvas.isConnected) return;
  canvas.width = W;
  canvas.height = H;
  canvas.getContext('2d')?.drawImage(result, 0, 0);
  canvas.dataset.painted = 'true';
}

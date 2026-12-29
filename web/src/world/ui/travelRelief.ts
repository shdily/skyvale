import { FrameStream } from '../../scene3d/manager/FrameStream';
import { loadChartArt, paintChartArtSteps, type ChartArt } from './chartLandmarks';
import { paintBackground, writeBands, type ChartPixels } from './chartLayers';
import { continentSurface } from '../render/painterly/ground';
import { WATER_LEVEL } from '../render/waterSurface';
import { W, H, type ReliefInput } from './chartPaint';
export { chartX, chartY } from './chartPaint';

const ink = new FrameStream();
interface Chart {
  input: ReliefInput;
  pending: Promise<HTMLCanvasElement>;
  stop: AbortController;
}
let chart: Chart | undefined;
interface LateArt {
  ready: Promise<ChartArt | undefined>;
  applying?: Promise<void>;
}
const lateArt = new WeakMap<HTMLCanvasElement,LateArt>();

function paintInFrames(steps: Generator<void,void>, signal: AbortSignal) {
  return new Promise<void>((resolve,reject) => {
    if (signal.aborted) return reject(signal.reason);
    const cancel = ink.enqueue(()=>{
      try {
        if (!steps.next().done) return 'more';
        resolve();
      } catch (error) { reject(error); }
      signal.removeEventListener('abort',cancel);
      return 'done';
    },false,()=>{
      try { steps.return(); }
      finally { reject(signal.reason); }
    });
    signal.addEventListener('abort',cancel,{once:true});
  });
}

/** One background per terrain. The worker never waits for optional sheets
 * and never sends a second copy of the relief when they arrive late. */
function workerChart(input: ReliefInput, signal: AbortSignal) {
  return new Promise<ChartPixels>((resolve,reject) => {
    const worker = new Worker(new URL('./chartPaint.worker.ts',import.meta.url), {type:'module'});
    let closed = false;
    const abort = () => stop(null,signal.reason);
    const timer = setTimeout(()=>stop(null,new Error('Chart worker timed out')),12000);
    function stop(bands: ChartPixels | null, error?: unknown) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      if (bands) resolve(bands);
      else reject(error ?? new Error('No relief pixels'));
    }
    signal.addEventListener('abort',abort,{once:true});
    worker.onmessage = ({data}:MessageEvent<ChartPixels | null>) => stop(data);
    worker.onerror = event => { event.preventDefault(); stop(null,event.message); };
    worker.onmessageerror = () => stop(null);
    // Clone the input once. Its buffer still backs the live terrain texture.
    try { worker.postMessage(input); } catch (error) { stop(null,error); }
  });
}

async function stamp(ctx: CanvasRenderingContext2D, sheets: ChartArt | undefined, signal: AbortSignal) {
  if (!signal.aborted && sheets?.some(Boolean)) {
    try { await paintInFrames(paintChartArtSteps(ctx,sheets),signal); }
    catch { /* A discarded image cannot invalidate usable terrain and routes. */ }
  }
}

async function makeChart(input: ReliefInput, signal: AbortSignal) {
  // Decode the transparent sheets in parallel with the worker. They only
  // need 52 small stamps, each interruptible in the same 1.2 ms frame queue.
  let sheets: ChartArt | undefined;
  const art = loadChartArt(signal).then(loaded=>sheets=loaded).catch(()=>undefined);
  let bands: ChartPixels | undefined;
  if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    try { bands = await workerChart(input,signal); }
    catch { /* Unsupported worker, paint the same layers locally below. */ }
  }
  if (signal.aborted) throw signal.reason;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  // Detaching a canvas does not free its backing store. Drop it when the
  // world releases the cache, including a cancellation midway through ink.
  signal.addEventListener('abort',()=>{canvas.width=canvas.height=0;},{once:true});
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  if (!ctx) throw new Error('No chart canvas');

  function* compose(pen: CanvasRenderingContext2D) {
    if (bands) {
      try { yield* writeBands(pen,bands); return; }
      catch { /* Missing ImageData support or an invalid transfer. */ }
      finally { bands=undefined; }
    }
    yield* paintBackground(pen,input);
  }
  await paintInFrames(compose(ctx),signal);
  if (signal.aborted) throw signal.reason;

  if (sheets) await stamp(ctx,sheets,signal);
  else {
    const layer: LateArt = {ready:art};
    lateArt.set(canvas,layer);
    void art.then(decoded=>layer.applying=stamp(ctx,decoded,signal)).finally(()=>lateArt.delete(canvas));
  }
  if (signal.aborted) throw signal.reason;
  return canvas;
}

/** Release on world teardown or terrain replacement. A panel close should
 * just detach the canvas so the same relief can finish and be reused. */
export function cancelTravelChart() {
  const old = chart;
  chart = undefined;
  old?.stop.abort();
}

export function prepareTravelChart(source?: ReliefInput) {
  const image = continentSurface.landData.value?.image;
  if (!image?.data && !source) return;
  const {x:origin, y:width, z:depth} = continentSurface.landMap.value;
  const input = source ? {...source} : {data:image!.data as Uint8Array, cols:image!.width, rows:image!.height, origin, width, depth, water:WATER_LEVEL};
  const old = chart?.input;
  if (old && old.data===input.data && old.cols===input.cols && old.rows===input.rows &&
      old.origin===input.origin && old.width===input.width && old.depth===input.depth && old.water===input.water) {
    return chart!.pending;
  }
  cancelTravelChart();
  const stop = new AbortController();
  const pending = makeChart(input,stop.signal);
  chart = {input,pending,stop};
  // A failed speculative paint must not poison future map visits.
  void pending.catch(() => {
    if (chart?.pending === pending) cancelTravelChart();
  });
  return pending;
}

export async function drawTravelChart(canvas: HTMLCanvasElement, source?: ReliefInput) {
  const request = prepareTravelChart(source);
  if (!request) return;
  let result;
  try { result = await request; }
  catch (error) {
    if (error instanceof DOMException && error.name==='AbortError') return;
    throw error;
  }
  // FlatAtlas owns its own canvas. Copy once, outside an active stamp pass.
  // If the sheets are still downloading, mirror only the missing strokes.
  const layer = lateArt.get(result);
  if (layer?.applying) await layer.applying;
  if (!canvas.isConnected || chart?.pending !== request) return;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  if (!ctx) throw new Error('No atlas canvas');
  ctx.drawImage(result,0,0);
  canvas.dataset.painted = 'true';
  if (layer && !layer.applying) void layer.ready.then(decoded=>{
    if (canvas.isConnected && chart?.pending===request) return stamp(ctx,decoded,chart.stop.signal);
  });
}

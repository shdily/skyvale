import { FrameStream } from '../../scene3d/manager/FrameStream';
import { loadChartArt, paintChartArtSteps, type ChartArt } from './chartLandmarks';
import { paintBackground, writeBands, type ChartTransfer } from './chartLayers';
import { continentSurface } from '../render/painterly/ground';
import { WATER_LEVEL } from '../render/waterSurface';
import { W, H, type ReliefInput } from './chartPaint';
export { chartX, chartY } from './chartPaint';

const ink = new FrameStream();
interface Chart {
  input: ReliefInput;
  pending: Promise<HTMLCanvasElement>;
  stop: AbortController;
  mirrors: WeakSet<HTMLCanvasElement>;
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
  return new Promise<ChartTransfer>((resolve,reject) => {
    const worker = new Worker(new URL('./chartPaint.worker.ts',import.meta.url), {type:'module'});
    let closed = false;
    const abort = () => stop(null,signal.reason);
    const timer = setTimeout(()=>stop(null,new Error('Chart worker timed out')),12000);
    function stop(bands: ChartTransfer | null, error?: unknown) {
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
    worker.onmessage = ({data}:MessageEvent<ChartTransfer | null>) => stop(data);
    worker.onerror = event => { event.preventDefault(); stop(null,event.message); };
    worker.onmessageerror = () => stop(null);
    // A structured clone of a view includes its whole archive (both height
    // grids, meadow margins and trees). Transfer only a private pigment copy.
    try {
      if (input.data.byteLength === input.data.buffer.byteLength) worker.postMessage(input);
      else {
        const data = new Uint8Array(input.data);
        worker.postMessage({...input,data},[data.buffer]);
      }
    } catch (error) { stop(null,error); }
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
  let bands: ChartTransfer | undefined;
  if (typeof Worker !== 'undefined') {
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
      try {
        if (Array.isArray(bands)) yield* writeBands(pen,bands);
        else {
          if (!(bands.texture instanceof Float32Array) || bands.texture.length!==512*512 ||
              !Number.isInteger(bands.seed)) throw new Error('Invalid relief brush state');
          yield* writeBands(pen,bands.bands);
          // WebKit's canvas-free worker transferred these strips exclusively
          // to us. Release 14 MB before painting the towns and paths.
          bands.bands.length=0;
          yield* paintBackground(pen,input,bands);
        }
        return;
      }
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
  // The packed terrain returns a new view of the same bytes on each visit.
  if (old && old.data.buffer===input.data.buffer && old.data.byteOffset===input.data.byteOffset &&
      old.data.byteLength===input.data.byteLength && old.cols===input.cols && old.rows===input.rows &&
      old.origin===input.origin && old.width===input.width && old.depth===input.depth && old.water===input.water) {
    return chart!.pending;
  }
  cancelTravelChart();
  const stop = new AbortController();
  const pending = makeChart(input,stop.signal);
  chart = {input,pending,stop,mirrors:new WeakSet()};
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
  if (!canvas.isConnected || chart?.pending !== request || chart.mirrors.has(canvas)) return;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  if (!ctx) throw new Error('No atlas canvas');
  ctx.drawImage(result,0,0);
  canvas.dataset.painted = 'true';
  // A second effect for this same display must not register a second set
  // of 52 translucent strokes while the decorative sheets are decoding.
  chart.mirrors.add(canvas);
  if (layer && !layer.applying) void layer.ready.then(decoded=>{
    if (chart?.pending!==request) return;
    if (!canvas.isConnected) { chart.mirrors.delete(canvas); return; }
    return stamp(ctx,decoded,chart.stop.signal);
  });
}

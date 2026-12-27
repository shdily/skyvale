import { DISCS, SPANS } from '../graph/windReach';
import { EXPEDITION_PLACES, expeditionTrailX } from '../graph/expeditionLayout';
import { RIVER_GORGES, gorgeCenterX, gorgePoolEnd } from '../graph/riverGorges';
import { loadChartArt, paintChartArt } from './chartLandmarks';
import { continentSurface } from '../render/painterly/ground';
import { WATER_LEVEL } from '../render/waterSurface';

import { paintRelief, W, H, u, v, type ReliefInput } from './chartPaint';
export { chartX, chartY } from './chartPaint';

let chart: Promise<HTMLCanvasElement> | undefined;
let chartSource: ArrayBufferView | undefined;

// Clone the data, never transfer the texture buffer still used by WebGL.
async function makeChart(input: ReliefInput) {
  const art = loadChartArt();
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  // A detached GPU-backed canvas can be discarded under 3D memory pressure.
  // Keep this single, static texture CPU-backed between map visits.
  const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
  let worker: Worker | undefined;
  try {
    const bitmap = await new Promise<ImageBitmap>((resolve, reject) => {
      worker = new Worker(new URL('./chartPaint.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = e => resolve(e.data);
      worker.onerror = e => { e.preventDefault(); reject(e.message); };
      worker.onmessageerror = reject;
      worker.postMessage(input);
    });
    try {
      ctx.drawImage(bitmap, 0, 0);
      // Force the transfer to finish *before* closing the bitmap. The
      // relief is opaque everywhere, including the open sea.
      if (!ctx.getImageData(W >> 1, H >> 1, 1, 1).data[3]) throw new Error('Empty relief transfer');
    } finally {
      bitmap.close();
    }
  } catch {
    // A blocked worker or an older WebView should still respond to the back
    // button while the map is being shaded on the main thread.
    let start = performance.now();
    for (const _ of paintRelief(ctx, input)) {
      if (performance.now() - start < 6) continue;
      await new Promise(resolve => setTimeout(resolve, 0));
      start = performance.now();
    }
  } finally {
    worker?.terminate();
  }
  ctx.lineJoin=ctx.lineCap='round';
  const route=(coords:number[][],stroke:string,size:number)=>{
    ctx.beginPath();
    for (const [x,z] of coords) ctx.lineTo(u(x),v(z));
    ctx.strokeStyle=stroke;ctx.lineWidth=size;ctx.stroke();
  };
  for (const g of RIVER_GORGES) {
    const path=Array.from({length:50},(_,i)=>{
      const z=g.drops[0].lip+(gorgePoolEnd(g,g.drops.length-1)-g.drops[0].lip)*i/49;
      return [gorgeCenterX(g,z),z];
    });
    route(path,'#386e70a6',13);
    route(path,'#4bbac6c9',10);
    for(const d of g.drops) {
      const px=u(gorgeCenterX(g,d.pool)),py=v(d.pool);
      const pool=ctx.createRadialGradient(px,py,1,px,py,d.width*.9);
      pool.addColorStop(0,'#fffde6');
      pool.addColorStop(.34,'#adf0d9d9');
      pool.addColorStop(1,'#55b7c300');
      ctx.fillStyle=pool;
      ctx.fillRect(px-d.width,py-d.width,d.width*2,d.width*2);
    }
  }
  for (const place of EXPEDITION_PLACES) {
    const path=Array.from({length:32},(_,i)=>{
      const z=place.approachZ+(place.z-place.approachZ)*i/31;
      return [expeditionTrailX(place,z),z];
    });
    route(path,'#7950319c',4.2);route(path,'#ffe7a9',2.4);
  }
  // Use the actual bridge endpoints, including the bent approach from the ridge.
  ctx.save();
  ctx.lineCap='round';
  for (const s of SPANS) {
    ctx.beginPath();ctx.moveTo(u(s.a.x),v(s.a.z));ctx.lineTo(u(s.b.x),v(s.b.z));
    ctx.lineWidth=4;ctx.strokeStyle='#6858416b';ctx.stroke();
    ctx.lineWidth=2;ctx.strokeStyle='#fff5ce';ctx.stroke();
  }
  for (const p of DISCS) {
    const x=u(p.x),y=v(p.z);
    ctx.fillStyle='#b48d51';
    ctx.strokeStyle='#fff5cc';
    ctx.lineWidth=1.6;
    ctx.beginPath();ctx.arc(x,y,Math.min(5,p.r*.5),0,Math.PI*2);
    ctx.fill();ctx.stroke();
  }
  ctx.restore();
  // Never delay a usable chart for the optional illustration sheets.
  void art.then(sheets=>paintChartArt(ctx,sheets));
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

import { DISCS, SPANS } from '../graph/windReach';
import { EXPEDITION_PLACES, expeditionTrailX } from '../graph/expeditionLayout';
import { RIVER_GORGES, gorgeCenterX, gorgePoolEnd } from '../graph/riverGorges';
import { WORLD_SECTORS } from '../graph/worldContent';
import { ADVENTURE_CAMPS } from '../render/adventureLocations';
import { continentSurface } from '../render/painterly/ground';
import { WATER_LEVEL } from '../render/waterSurface';

import { paintRelief, W, H, u, v, type ReliefInput } from './chartPaint';
export { chartX, chartY } from './chartPaint';

let chart: Promise<HTMLCanvasElement> | undefined;
let chartSource: ArrayBufferView | undefined;

// Clone the data, never transfer the texture buffer still used by WebGL.
async function makeChart(input: ReliefInput) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  let worker: Worker | undefined;
  try {
    const bitmap = await new Promise<ImageBitmap>((resolve, reject) => {
      worker = new Worker(new URL('./chartPaint.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = e => resolve(e.data);
      worker.onerror = e => { e.preventDefault(); reject(e.message); };
      worker.onmessageerror = reject;
      worker.postMessage(input);
    });
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
  } catch {
    // Offline reloads and browsers without OffscreenCanvas use identical colors.
    paintRelief(ctx, input);
  } finally {
    worker?.terminate();
  }
  ctx.lineJoin=ctx.lineCap='round';
  const draw=(path:string,fill:string,stroke='',line=1)=>{
    const p=new Path2D(path);
    if(fill){ctx.fillStyle=fill;ctx.fill(p);}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke(p);}
  };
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
    route(path,'#204864a8',23);route(path,'#3dabb5',18);route(path,'#cff8dc',4);
    for(const d of g.drops) {
      ctx.beginPath();ctx.ellipse(u(gorgeCenterX(g,d.pool)),v(d.pool),d.width,7,0,0,Math.PI*2);
      ctx.fillStyle='#63c2c3';ctx.fill();ctx.strokeStyle='#d9f7df';ctx.lineWidth=2;ctx.stroke();
    }
  }
  for (const place of EXPEDITION_PLACES) {
    const path=Array.from({length:32},(_,i)=>{
      const z=place.approachZ+(place.z-place.approachZ)*i/31;
      return [expeditionTrailX(place,z),z];
    });
    route(path,'#765638b3',6);route(path,'#ffe4a3',3);
  }
  // The sunset anchorage and pier at the western coast.
  ctx.save();ctx.translate(u(-127),v(10));
  draw('M-37 10 Q-7 15 34 7L20 24H-22Z','#8b4a33','#583725',2);
  draw('M-5 -45V11 M13 -27V9','','#513825',4);
  draw('M-9 -41Q-10 -17 -35 3L-9 4Z M-1 -38L10 4H-1Z M17 -26Q26 -17 34 3H17Z','#fff2c7','#8c653d',1.5);
  draw('M-4 -47L-4 -36 -26 -45Z','#cf5334');
  draw('M-39 24Q-26 19 -13 27T16 27T45 24','','#def5da',2);
  ctx.restore();
  // Each settlement shares the camp coordinate with its arrival checkpoint.
  for(const region of WORLD_SECTORS) {
    const camp=ADVENTURE_CAMPS[region.id];
    for(let i=0;i<5;i++) {
      ctx.save();ctx.translate(u(camp.x)+[28,-38,0,46,-22][i],v(camp.z)+[-26,-18,-39,11,17][i]);
      const s=i===2?1.52:.91;ctx.scale(s,s);
      draw('M-13 1V-21L1 -32 14 -20V2L1 6Z','#ffe8b9','#534644',2);
      draw('M1 -28 14 -20V2L1 6Z','#b78b69');
      draw('M-17 -19 -2 -37 11 -33 20 -13 0 -18 -4 -25 -11 -17Z',region.stage===1?'#b84e3b':region.stage===2?'#257977':'#775484','#563b3c',1.7);
      draw('M-9 2V-8Q-6 -13 -3 -8V4Z M5 -10H9V-4H5Z','#4b4345');
      ctx.restore();
    }
  }
  // Use the actual bridge endpoints, including the bent approach from the ridge.
  ctx.save();
  ctx.lineCap='round';
  for (const s of SPANS) {
    ctx.beginPath();ctx.moveTo(u(s.a.x),v(s.a.z));ctx.lineTo(u(s.b.x),v(s.b.z));
    ctx.lineWidth=10;ctx.strokeStyle='#284263';ctx.stroke();
    ctx.lineWidth=5;ctx.strokeStyle='#ffe9a4';ctx.stroke();
  }
  for (const p of DISCS) {
    ctx.save();ctx.translate(u(p.x),v(p.z));
    ctx.beginPath();ctx.arc(0,0,p.r*1.78,0,Math.PI*2);
    ctx.fillStyle='#27728a';ctx.fill();ctx.lineWidth=3;ctx.strokeStyle='#ffdc97';ctx.stroke();
    if (p.r>8) draw('M0 -19 6 -5 15 -1 7 3 0 15 -7 3 -15 -1 -6 -5Z','#8ee4d2','#143c64',2);
    ctx.restore();
  }
  ctx.restore();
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

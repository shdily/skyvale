import { DISCS, SPANS } from '../graph/windReach';
import { EXPEDITION_PLACES, expeditionTrailX } from '../graph/expeditionLayout';
import { RIVER_GORGES, gorgeCenterX, gorgePoolEnd } from '../graph/riverGorges';
import { W, H, u, v } from './chartPaint';

export interface ChartPixels {
  pixels?: Uint8ClampedArray;
  final: boolean;
}

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Same grid and brush order on a worker or a fallback DOM canvas. */
export function* paintPaths(ctx: Pen) {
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
    yield;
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
    yield;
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
}

/** Subarray views borrow the transferred buffer, including a short last
 * band. Do not synchronously read back the active display canvas. */
export function* writeBands(ctx: CanvasRenderingContext2D, pixels: Uint8ClampedArray) {
  if (pixels.length !== 4*W*H || !pixels[4*((H>>1)*W+(W>>1))+3]) {
    throw new Error('Invalid relief transfer');
  }
  for (let y=0; y<H; y+=48) {
    const rows = Math.min(48,H-y);
    const span = pixels.subarray(4*y*W,4*(y+rows)*W);
    ctx.putImageData(new ImageData(span,W,rows),0,y);
    yield;
  }
}

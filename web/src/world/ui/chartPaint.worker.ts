import { paintRelief, W, H, type ReliefInput } from './chartPaint';
import { paintPaths, type ChartPixels } from './chartLayers';
import { paintChartArt, type ChartUrls } from './chartLandmarks';

type Request = { input: ReliefInput; urls: ChartUrls };
type Sheets = [ImageBitmap | undefined, ImageBitmap | undefined, ImageBitmap | undefined];

async function draw({input,urls}: Request) {
  const canvas = new OffscreenCanvas(W,H);
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  if (!ctx) throw new Error('No background canvas');
  const release = new AbortController();
  const timeout = setTimeout(()=>release.abort(),12000);
  const load = async (url:string) => {
    try {
      const response = await fetch(url,{signal:release.signal});
      if (response.ok) return await createImageBitmap(await response.blob());
    } catch { /* Decorative sheets are optional offline. */ }
    return undefined;
  };
  let sheets: Sheets | undefined;
  const art = Promise.all([load(urls[0]),load(urls[1]),load(urls[2])]).then(data => sheets = data);
  const send = (final:boolean) => {
    const pixels = ctx.getImageData(0,0,W,H).data;
    self.postMessage({pixels,final} satisfies ChartPixels,{transfer:[pixels.buffer]});
  };
  try {
    // Let image decode callbacks run while the CPU raster is still in flight.
    // The normal path only transfers a single, fully composited pixel buffer.
    ctx.save();
    let next = performance.now()+32;
    for (const _ of paintRelief(ctx,input)) {
      if (!sheets && performance.now() >= next) {
        await new Promise(resolve=>setTimeout(resolve,0));
        next = performance.now()+32;
      }
    }
    ctx.restore();
    for (const _ of paintPaths(ctx)) { /* CPU worker */ }
    const sentBase = !sheets;
    if (sentBase) send(false);
    const result = await art;
    if (result.some(Boolean)) {
      paintChartArt(ctx,result);
      send(true);
    } else {
      // The roads are still usable if the decorative sheets are missing.
      if (sentBase) self.postMessage({final:true} satisfies ChartPixels);
      else send(true);
    }
  } finally {
    clearTimeout(timeout);
    release.abort();
    for (const image of sheets ?? []) image?.close();
  }
}

self.onmessage = ({data}:MessageEvent<Request>) => {
  void draw(data).catch(()=>self.postMessage({final:true} satisfies ChartPixels));
};

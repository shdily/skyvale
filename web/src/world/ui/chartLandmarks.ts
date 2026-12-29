import { WORLD_SECTORS } from '../graph/worldContent';
import { FRONTIER_SITES } from '../graph/outerRanges';
import { RIVER_GORGES, gorgeCenterX } from '../graph/riverGorges';
import { HALL_STOPS } from '../graph/hallStops';
import { PLATFORMS } from '../graph/windReach';
import { ADVENTURE_CAMPS } from '../render/adventureLocations';
import { u, v } from './chartPaint';

type Point = { x:number; z:number };
type Plate = HTMLImageElement | ImageBitmap | undefined;
export type ChartArt = [Plate,Plate,Plate];
export type ChartUrls = [string,string,string];
export const chartArtUrls = (): ChartUrls => {
  const url = (name:string) => new URL(import.meta.env.BASE_URL+'art/atlas/'+name+'.webp',document.baseURI).href;
  return [url('ports'),url('ranges'),url('capitals')];
};

function plate(url:string, signal:AbortSignal):Promise<Plate> {
  return new Promise(resolve=>{
    if (signal.aborted) return resolve(undefined);
    const image = new Image();
    const finish = (loaded?:HTMLImageElement) => {
      signal.removeEventListener('abort',cancel);
      resolve(loaded);
    };
    const cancel = () => {
      image.removeAttribute('src');
      finish();
    };
    signal.addEventListener('abort',cancel,{once:true});
    try {
      image.decoding = 'async';
      image.src = url;
      void image.decode().then(()=>finish(image),()=>finish());
    } catch { finish(); }
  });
}

export async function loadChartArt(signal?:AbortSignal): Promise<ChartArt> {
  if (signal?.aborted) return [undefined,undefined,undefined];
  const [ports,ranges,capitals] = chartArtUrls();
  // Don't retain the cached canvas for an image which never decodes.
  // A failed or slow sheet must not discard the other two.
  const request = new AbortController();
  const cancel = () => request.abort();
  const timeout = setTimeout(cancel,12000);
  signal?.addEventListener('abort',cancel,{once:true});
  try {
    return await Promise.all([plate(ports,request.signal),plate(ranges,request.signal),plate(capitals,request.signal)]);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort',cancel);
  }
}

// The transparent sheets are drawn once, at map resolution. A landmark
// grows north from its base. Its picture is decorative, never a hit target.
type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export function* paintChartArtSteps(ctx:Pen,[ports,ranges,capitals]:ChartArt) {
  const strokes: VoidFunction[]=[];
  function stamp(art:Plate,idx:number,base:Point,size:number,foot=.86) {
    if(!art)return;
    const stride=art.width/3;
    const split=art===ports ? art.height*15/32 : art.height/2;
    const sy=idx<3?0:split, sh=idx<3?split:art.height-split;
    const h=size*sh/stride;
    const trim=art===capitals && idx===4 ? 7 : 0;
    strokes.push(()=>ctx.drawImage(art,idx%3*stride+trim,sy,stride-trim,sh,u(base.x)-size/2,v(base.z)-h*foot,size,h));
  }

  // Small distant stands frame the valleys without covering street plans.
  const groves=[
    [-403,-190,3,62],[-281,-130,3,50],[-177,99,4,37],
    [27,32,3,39],[60,55,4,45],[6,124,4,50],[114,112,3,54],[260,62,3,46],
    [267,-43,3,32],[160,164,3,46],[343,110,5,49],[420,112,5,38],[480,53,5,47],
    [536,-5,3,47],[605,221,5,55],[-221,330,4,53],[-139,382,3,73],[83,309,3,44],
    [284,300,5,39],[582,400,5,53],[684,484,3,72],[885,237,5,53],
  ];
  for(const [x,z,idx,size] of groves) stamp(ranges,idx,{x,z},size);
  const relief:Record<string,[number,number]>={
    'cedar-saddle':[3,85],'white-comb':[0,150],'icefield':[0,157],'mist-summit':[0,115],
    'copper-crown':[1,94],'orchard':[5,96],'glacier-beacon':[0,110],'longwall':[1,119],
    'red-quarry':[1,147],'snow-lanterns':[3,102],'ice-arch':[0,113],'poppy-pass':[4,74],
    'glass-hill':[0,109],'violet-shelf':[5,69],'sunfield':[4,89],'glow-cap':[5,111],
  };
  for(const place of FRONTIER_SITES) {
    if(place.id==='west-light')stamp(ports,5,place,100);
    else if (place.id==='red-sails')stamp(ports,3,place,86);
    else if (relief[place.id]) {
      const [idx,size]=relief[place.id];
      stamp(ranges,idx,place,size);
    }
  }
  for(const valley of RIVER_GORGES){
    const z=valley.drops[valley.drops.length-1].pool;
    const base={x:gorgeCenterX(valley,z),z};
    const size=90+(z-valley.drops[0].lip)*.42;
    if (valley.id==='golden-rim')stamp(capitals,4,base,size,.81);
    else if (valley.id==='amethyst-coast')stamp(capitals,5,base,size,.81);
    else stamp(ranges,2,base,size,.81);
  }
  const halls={quay:[3,88],orrery:[0,96],summit:[1,96],tempest:[2,110]} as const;
  for(const place of HALL_STOPS){
    const [idx,size]=halls[place.hall];
    stamp(capitals,idx,place,size);
    if(place.hall==='quay')stamp(ports,3,{x:place.x+39,z:place.z+12},56);
  }
  stamp(ports,4,PLATFORMS.center,130,.76);
  for(const region of WORLD_SECTORS){
    const camp=ADVENTURE_CAMPS[region.id];
    stamp(ports,region.stage-1,camp,region.stage===1?125:115);
  }
  ctx.save();
  try {
    ctx.imageSmoothingEnabled=true;
    ctx.imageSmoothingQuality='high';
    for (const stroke of strokes) { stroke(); yield; }
  } finally { ctx.restore(); }
}

export function paintChartArt(ctx:Pen,sheets:ChartArt) {
  for (const _ of paintChartArtSteps(ctx,sheets)) { /* CPU worker */ }
}

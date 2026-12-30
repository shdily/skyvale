import { MARKET } from '../render/marketLayout';
import { CASTLE } from '../render/highCastleLayout';
import { BRIDGES, CANAL, FRUIT_TREES, TOWN_BOUNDS } from '../render/townPlan';
import { BASTIONS, CITY_TREES, CITY_WALLS, RAMPART, NORTH, SOUTH, TILT_YARD } from '../render/royalParcels';
import { courtRoofs, courtStreets, marketRoofs, marketStreets } from './cityCartography';
import { FRONTIER_BOUNDS, settlementAt } from '../graph/outerRanges';

export interface ReliefInput {
  data: Uint8Array;
  cols: number;
  rows: number;
  origin: number;
  width: number;
  depth: number;
  water: number;
}

// North is -Z in both the wilderness and this chart. Leave a margin for
// the compass and the edge of the sea beyond the playable bounds.
const west = FRONTIER_BOUNDS.minX - 22, north = FRONTIER_BOUNDS.minZ - 19;
export const chartWidth = FRONTIER_BOUNDS.maxX + 22 - west;
export const chartDepth = FRONTIER_BOUNDS.maxZ + 19 - north;
export const chartX = (x: number) => (x-west)/chartWidth*100;
export const chartY = (z: number) => (z-north)/chartDepth*100;
// Bound the cached raster as the world expands and derive the sampling
// increment from its actual size.
const density = Math.min(2, Math.sqrt(3_500_000/(chartWidth*chartDepth)));
export const W = Math.round(chartWidth*density), H = Math.round(chartDepth*density);
export const CHART_BAND_ROWS = 48;
export const chartPosition = (u:number,v:number) => ({x:west+u*chartWidth,z:north+v*chartDepth});
export const u = (x: number) => chartX(x)*W/100;
export const v = (z: number) => chartY(z)*H/100;
// Heights are measured from the water surface. Even the farthest shore in
// the land texture is only about five metres deep. A fine lookup table
// keeps that short range smooth, including the sand and surf transition.
const stops=[
  [-6,30,90,132],[-3.4,36,120,156],[-2,43,151,172],[-1.18,69,182,183],
  [-.47,126,213,194],[-.14,192,235,209],[0,255,250,216],
  [.48,246,218,157],[1.18,234,206,144],[2.25,197,202,124],
  [5,164,193,111],[9,127,176,110],[15,108,165,118],
  [24,116,166,121],[36,163,181,112],[51,190,177,122],
  [63,177,155,116],[76,154,144,124],[88,143,151,150],
  [100,173,187,187],[116,214,226,220],[147,247,244,225],
];
const tones=new Float32Array(4096*3);
for(let i=0,j=1;i<4096;i++){
  const h=i/20-6;
  while(j<stops.length-1 && stops[j][0]<h)j++;
  const a=stops[j-1],b=stops[j],t=Math.min(1,(h-a[0])/(b[0]-a[0]));
  for(let k=0;k<3;k++)tones[3*i+k]=a[k+1]+(b[k+1]-a[k+1])*t;
}
const clamp=(n:number)=>Math.min(1,Math.max(0,n));
const smooth=(t:number)=>t*t*(3-2*t);

type Pen=CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// Deterministic pigment and short ridge creases. Precompute the finer
// octaves once, rather than evaluating several noises at every map pixel.
function* paperNoise(roll:()=>number){
  const grain=new Float32Array(256*256);
  for(let i=0;i<grain.length;i++){
    if(i%8192===0)yield;
    grain[i]=roll()-.5;
  }
  const value=(x:number,y:number,mask:number)=>{
    const i=x|0,j=y|0,u=smooth(x-i),v=smooth(y-j);
    const a=(j&mask)<<8,b=((j+1)&mask)<<8,l=i&mask,r=(i+1)&mask;
    return (grain[a+l]*(1-u)+grain[a+r]*u)*(1-v)+(grain[b+l]*(1-u)+grain[b+r]*u)*v;
  };
  // Each octave must wrap at the same 512-pixel period, even after
  // the previous octave has displaced its sample points.
  const texture=new Float32Array(512*512);
  for(let y=0;y<512;y++){
    if(y%4===0)yield;
    for(let x=0;x<512;x++){
      const a=value(x/2,y/2,255);
      const b=value((x+1024+a*2)/8,(y+1024+a*2)/8,63);
      const c=value((x+4096+b*5)/16,(y+4096+b*5)/16,31);
      const d=value((x+8192+c*9)/32,(y+8192+c*9)/32,15);
      texture[y*512+x]=a*.10+b*.21+c*.33+d*.53;
    }
  }
  return texture;
}

// The terrain pass uses only typed arrays. WebKit can run it in a worker
// even where a 2D OffscreenCanvas isn't available. Keep the brush state
// so that the exact same trees and wave strokes can be inked afterwards.
export interface TerrainPass {
  bands: Uint8ClampedArray[];
  texture: Float32Array;
  seed: number;
}

export function* paintTerrain({data, cols, rows, origin, width, depth, water}: ReliefInput, ctx?: Pen) {
  let seed=92;
  function roll() { seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296; }
  const texture=yield* paperNoise(roll);
  const heights=new Float32Array(cols*rows);
  for(let i=0;i<heights.length;i++) {
    if(i%16384===0)yield;
    heights[i]=(256*data[4*i]+data[4*i+1])*185/65535-10-water;
  }
  const dx=(cols-1)/width, dz=(rows-1)/depth;
  const startX=(west-origin+width/2)*dx,startZ=(north+depth/2)*dz;
  const stepX=chartWidth*dx/W, stepZ=chartDepth*dz/H;
  // Northwest skylight, a broad penumbra behind each ridge and occlusion
  // where valleys meet. Build them at the source resolution. Interpolate
  // the light as well as the height to avoid the texture's cell boundaries.
  const light=new Float32Array(heights.length);
  // Only the western and northwestern neighbours can cast this shadow.
  // Keep two rows with exactly the same Float32 rounding as the full grid.
  const horizon=new Float32Array(2*cols);
  for(let y=2;y<rows-2;y++){
    if(y%16===0)yield;
    const now=(y&1)*cols, previous=cols-now;
    for(let x=2;x<cols-2;x++){
      const p=y*cols+x,h=heights[p];
      const a=heights[p-1],b=heights[p+1],c=heights[p-cols],d=heights[p+cols];
      const sun=(b-a)*dx*.57+(d-c)*dz*.38;
      const crest=4*h-a-b-c-d;
      horizon[now+x]=Math.max(h,horizon[previous+x-1]-3.7,horizon[now+x-1]-4.6);
      light[p]=sun/(1.1+Math.abs(sun))*.88+Math.min(.15,Math.max(-.22,crest*.043))
        -clamp((horizon[now+x]-h)*.09)*.31;
    }
  }
  // Reuse one strip for a local canvas. A canvas-free worker instead
  // transfers ownership of each finished strip without an extra copy.
  const bands: Uint8ClampedArray[]=[];
  let local=ctx?.createImageData(W,CHART_BAND_ROWS);
  let rgba=local?.data ?? new Uint8ClampedArray(4*W*CHART_BAND_ROWS);
  for(let py=0;py<H;py++) {
    if (py % 4 === 0) yield;
    const bandY=py%CHART_BAND_ROWS;
    if (!bandY && (py || H<CHART_BAND_ROWS)) {
      const rows=Math.min(CHART_BAND_ROWS,H-py);
      if (ctx && local?.height!==rows) local=ctx.createImageData(W,rows);
      rgba=local?.data ?? new Uint8ClampedArray(4*W*rows);
    }
    let k=bandY*W*4;
    const z=startZ+py*stepZ,j=z|0,g=z-j,row=j*cols,grainRow=(py&511)<<9;
    const northern=clamp((-310-north-py*chartDepth/H)/194);
    for(let px=0;px<W;px++,k+=4) {
      const x=startX+px*stepX,i=x|0,f=x-i,l=row+i,r=l+cols;
      const h=(heights[l]*(1-f)+heights[l+1]*f)*(1-g)+(heights[r]*(1-f)+heights[r+1]*f)*g;
      const t=grainRow+(px&511),pigment=texture[t],tooth=roll()-.5;
      const salt=tooth*7;
      let red:number,green:number,blue:number;
      if(h<0) {
        const ripple=texture[((py*3&511)<<9)+((px>>1)&511)];
        const n=3*Math.max(0,Math.min(120,Math.round(120+h*(20+pigment*9+ripple*4))));
        const crest=Math.abs(h+.54+ripple*.27);
        const gleam=13*pigment+23*ripple+(ripple>.22?11:0)
          +(crest<.075?clamp(pigment*3+.52)*39:0);
        red=tones[n]+gleam;green=tones[n+1]+gleam;blue=tones[n+2]+gleam;
      } else {
        const shade=(light[l]*(1-f)+light[l+1]*f)*(1-g)+(light[r]*(1-f)+light[r+1]*f)*g;
        const alpine=clamp((h-28)*.023+northern*.29);
        const east=clamp((px/W-.36)*3);
        const colour=h+Math.min(h*.4,5+16*alpine)*pigment+alpine*northern*31;
        const n=3*Math.min(4095,Math.round(120+colour*20));
        const rock=Math.abs(texture[(((py+1)&511)<<9)+((px+1)&511)])
          -Math.abs(texture[(((py-1)&511)<<9)+((px-1)&511)]);
        const wash=pigment*(.53+alpine*.11)+shade+rock*alpine*1.65;
        const cool=east*clamp(h*.21);
        red=tones[n]+wash*100-cool*21;
        green=tones[n+1]+wash*70-cool*5;
        blue=tones[n+2]+wash*36+cool*27;
      }
      rgba[k]=red+salt;rgba[k+1]=green+salt;rgba[k+2]=blue+salt;rgba[k+3]=255;
    }
    if (bandY+1===CHART_BAND_ROWS || py+1===H) {
      yield;
      if (ctx && local) ctx.putImageData(local,0,py-bandY);
      else bands.push(rgba);
    }
  }
  return {bands,texture,seed};
}

export function* paintRelief(ctx:Pen,input: ReliefInput, terrain?:TerrainPass) {
  const {data,cols,rows,origin,width,depth,water}=input;
  const base=terrain ?? (yield* paintTerrain(input,ctx));
  let {seed}=base;
  const {texture}=base;
  function roll() { seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296; }
  const dx=(cols-1)/width,dz=(rows-1)/depth;
  const startX=(west-origin+width/2)*dx,startZ=(north+depth/2)*dz;
  const stepX=chartWidth*dx/W,stepZ=chartDepth*dz/H;
  // The source is already resident on the UI thread. Sample just the
  // grove sites with the same Float32 rounding as the full terrain pass.
  function heightAt(x:number,y:number) {
    const i=4*(Math.round(startZ+y*stepZ)*cols+Math.round(startX+x*stepX));
    return Math.fround((256*data[i]+data[i+1])*185/65535-10-water);
  }
  ctx.lineJoin=ctx.lineCap='round';
  const draw=(path:string,fill:string,stroke='',line=1)=>{
    const p=new Path2D(path);
    if(fill){ctx.fillStyle=fill;ctx.fill(p);}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke(p);}
  };
  const crown=(x:number,y:number,r:number,summer:boolean)=>{
    const disc=(a:number,b:number,size:number,c:string)=>{
      ctx.beginPath();ctx.arc(a,b,size,0,Math.PI*2);ctx.fillStyle=c;ctx.fill();
    };
    disc(x+r*.44,y+r*.69,r*1.12,'#2351494a');
    disc(x,y,r,summer?'#587a43c0':'#29645cbf');
    disc(x-r*.21,y-r*.26,r*.86,summer?'#92ae55':'#5b9869');
    disc(x-r*.69,y+r*.27,r*.54,summer?'#91ae55':'#609666');
    disc(x-r*.19,y-r*.74,r*.58,summer?'#a9c167':'#7aae6b');
    disc(x-r*.66,y-r*.46,r*.45,summer?'#ced770c9':'#a1c875c9');
  };
  // Paint in small, irregular groves with breaks of meadow between them.
  // The mountain ranges themselves come from the terrain, not symbols.
  for(let n=0;n<8500;n++){
    if(n%8===0)yield;
    const x=roll()*W,y=roll()*H;
    const height=heightAt(x,y);
    const wet=texture[((y&511)<<9)+(x&511)];
    if(height<-.24 && roll()<.5) {
      ctx.strokeStyle='#f4fff381';ctx.lineWidth=.7+roll()*.8;
      ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+4,y+1,x+4+roll()*10,y-.4);ctx.stroke();
    }
    if(height<5||height>44||wet>-.012||settlementAt(west+x*chartWidth/W,north+y*chartDepth/H,10))continue;
    const summer=x<900 || roll()<.22;
    const radius=2.3+roll()*3.1;
    for(let j=0;j<5;j++){
      const cx=x+(roll()-.5)*radius*3.8,cy=y+(j-2)*radius*.66;
      if(heightAt(cx,cy)>3)
        crown(cx,cy,radius*(.55+roll()*.65),summer);
    }
  }
  // Bake buildings and paving once into the relief, not hundreds of DOM
  // nodes on every open. The street guide uses the same local geometry.
  for (const town of [true,false]) {
    yield;
    const origin=town?MARKET:CASTLE;
    ctx.save();
    ctx.translate(u(origin.x),v(origin.z));
    ctx.scale(W/chartWidth,H/chartDepth);
    const disc=(x:number,z:number,r:number,fill:string,rim:string)=>{
      ctx.beginPath();ctx.arc(x,z,r,0,Math.PI*2);
      ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=rim;ctx.lineWidth=1;ctx.stroke();
    };
    const {minX,maxX,minZ,maxZ}=town?TOWN_BOUNDS:{minX:-RAMPART,maxX:RAMPART,minZ:NORTH,maxZ:SOUTH};
    // A narrow edge of meadow softens the quarried slopes around the
    // town. Surface shading under the wash is still sampled from the hill.
    if(!town) {
      const apron=ctx.createRadialGradient(0,-15,38,0,-15,168);
      apron.addColorStop(0,'#a0b86cc7');apron.addColorStop(.78,'#94ac65a8');apron.addColorStop(1,'#99ad6900');
      ctx.fillStyle=apron;ctx.fillRect(-168,-183,336,336);
    }
    const paving=ctx.createLinearGradient(minX,minZ,maxX,maxZ);
    paving.addColorStop(0,town?'#b3bc75':'#91b796');
    paving.addColorStop(.5,town?'#dcb57c':'#d4c796');
    paving.addColorStop(1,town?'#b6966e':'#94ae96');
    ctx.fillStyle=paving;
    ctx.fillRect(minX,minZ,maxX-minX,maxZ-minZ);
    // Fine flecks pick up the paper grain in the surrounding wilderness.
    for(let i=0;i<2300;i++){
      if(i%192===0)yield;
      ctx.fillStyle=i%3?'#ffe3a437':'#6348321f';
      ctx.fillRect(minX+roll()*(maxX-minX),minZ+roll()*(maxZ-minZ),.8+roll()*3,.5+roll()*2);
    }
    for (const [road,w] of town?marketStreets:courtStreets) {
      yield;
      draw(road,'','#6c644582',w+2);
      draw(road,'','#e1bb7e',w+.5);
      draw(road,'','#ffebb4',w-1.25);
      ctx.setLineDash([2.2,3.3]);draw(road,'','#b8874f63',.85);ctx.setLineDash([]);
    }
    if(town) {
      // Fruit orchard and greenhouse flank the western lane.
      ctx.fillStyle='#96b16394';ctx.fillRect(-161,-54,47,106);
      const {west,east,north,south}=CANAL;
      const water=ctx.createLinearGradient(0,north,0,south);
      water.addColorStop(0,'#326973');water.addColorStop(.42,'#46a3ad');water.addColorStop(1,'#90dcca');
      ctx.fillStyle=water;ctx.fillRect(west,north,east-west,south-north);
      for(const b of BRIDGES){
        ctx.fillStyle='#774a32';ctx.fillRect(b.x-b.w/2,north-1,b.w,south-north+2);
        ctx.fillStyle='#df9f5f';
        for(let z=north-1;z<=south;z+=1.7)ctx.fillRect(b.x-b.w/2+.7,z,b.w-1.4,1.2);
      }
    }else{
      for(const b of CITY_WALLS){
        const l=b.x-b.w/2,t=b.z-b.d/2;
        ctx.fillStyle='#2535506b';ctx.fillRect(l+2,t+3,b.w,b.d);
        ctx.fillStyle='#596777';ctx.fillRect(l,t,b.w,b.d);
        ctx.fillStyle='#fff5c5';ctx.fillRect(l,t,b.w,b.d*.26);
        ctx.fillRect(l,t,1,b.d);
      }
      for(const {x,z,r} of BASTIONS){
        disc(x+1,z+2,r,'#484359','#42353562');
        disc(x,z,r,'#364468','#ffefb3');
        disc(x-r*.16,z-r*.2,r*.63,'#577e9f','#7ca0be');
        disc(x,z,1.1,'#ffe499','#ffdc91');
      }
      draw('M-11 46H-50V-56H50V46H11','#dbbe8a','#705748',5);
      draw('M-11 45H-50V-57H50V45H11','','#677c91',3.4);
      draw('M-11 44H-51V-58H49V44H11','','#ffeec0',1.2);
      draw('M0 43V27','','#bd5d51',8);
      draw('M0 43V27','','#e2976c',4);
      disc(TILT_YARD.x,TILT_YARD.z,20,'#a47a65','#fff1aa');
      disc(TILT_YARD.x,TILT_YARD.z,16,'#c9a46e','#ffe3a1');
      disc(TILT_YARD.x,TILT_YARD.z,7,'#b07551','#fde09f');
      disc(-95,-69,19,'#73a370','#fff1aa');
      disc(-95,-69,13,'#528d69','#c1db7e');
      disc(-95,-69,6,'#9ec46b','#f3e099');
    }
    const plaza=town?0:17;
    disc(0,plaza,11,'#ae8454','#ffe6a7');
    disc(0,plaza,8.6,'#399795','#f7e6b3');
    disc(0,plaza,5.5,'#82d4c3','#b6f2d2');
    disc(0,plaza,2.6,'#ffe6a8','#fff8d5');
    // Keep the footprint fixed. The sloping faces, eaves and short cast
    // shadow all take their light from the same northwest sky.
    let roofs=0;
    for(const {x,z,w,d,tile} of town?marketRoofs:courtRoofs) {
      if(roofs++%4===0)yield;
      const l=x-w/2,t=z-d/2;
      const inset=Math.min(w*.28,d*.37),far=d*.18;
      ctx.fillStyle='#41312857';ctx.fillRect(l+w*.09,t+far*1.46,w,d);
      ctx.fillStyle='#855639';ctx.fillRect(l,t+far,w,d);
      ctx.fillStyle='#f4c989';ctx.fillRect(l+1,t+d,w-2,far*.64);
      ctx.fillStyle=tile??'#a6533b';ctx.fillRect(l,t,w,d);
      ctx.save();
      ctx.translate(l,t);
      draw('M0 0H'+w+'L'+(w-inset)+' '+d/2+'H'+inset+'Z','#fff2b779');
      draw('M0 0V'+d+'L'+inset+' '+d/2+'Z','#ffdeb147');
      draw('M'+w+' 0V'+d+'L'+(w-inset)+' '+d/2+'Z','#24375160');
      ctx.strokeStyle='#ffe8b2';ctx.lineWidth=.65;ctx.strokeRect(0,0,w,d);
      ctx.fillStyle='#fff1bc';ctx.fillRect(inset-1,d/2-.5,w-2*inset+2,.95);
      if(d>15){
        ctx.fillStyle='#30274860';
        for(let i=2;i<w-2;i+=4)ctx.fillRect(i,d*.97,1.8,far*.64);
        draw('M0 0L'+inset+' '+d/2+'L0 '+d+'M'+w+' 0L'+(w-inset)+' '+d/2+'L'+w+' '+d,'','#ffeaa98c',.9);
        // Small awnings get one dormer. Larger halls have a second
        // tiled level inset under a gilded ridge.
        const lw=w*.52,lh=d*.45;
        ctx.translate(w*.24,d*.24);
        ctx.fillStyle='#35264360';ctx.fillRect(1,2,lw,lh);
        ctx.fillStyle=tile??'#a6533b';ctx.fillRect(0,0,lw,lh);
        ctx.fillStyle='#fff5cf5e';ctx.fillRect(0,0,lw,lh*.45);
        ctx.strokeStyle='#fff3c9';ctx.strokeRect(0,0,lw,lh);
        ctx.fillStyle='#ffd680';ctx.fillRect(-.8,lh*.5,lw+1.6,1.1);
        if(w>=30){
          ctx.setLineDash([.8,2]);ctx.strokeStyle='#fff9df88';
          for(let i=3;i<lw;i+=3)ctx.strokeRect(i,0,.3,lh);
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
    }
    let trees=0;
    for(const [x,z,kind] of town?FRUIT_TREES:CITY_TREES) {
      if(trees++%16===0)yield;
      crown(x,z,4,town||kind==='gold');
      if(kind==='coral'||kind==='iris')disc(x-.6,z-1,3,kind==='coral'?'#e99b86':'#a28baf','#ffdda6');
      if(town)disc(x+1,z-.6,.9,'#fcad50','#ffe095');
    }
    ctx.restore();
  }
}

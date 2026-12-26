import { FRONTIER_BOUNDS } from '../graph/outerRanges';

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
// The atlas is copied for display. Bound the two canvases as the world
// expands, and derive the sampling increment from the actual raster.
const density = Math.min(2, Math.sqrt(3_500_000/(chartWidth*chartDepth)));
export const W = Math.round(chartWidth*density), H = Math.round(chartDepth*density);
export const u = (x: number) => chartX(x)*W/100;
export const v = (z: number) => chartY(z)*H/100;
const palette = [
  ['#d8bb73','#cdd078','#94b46b','#738959','#ad8c62','#eed9a3'],
  ['#e2cc8d','#8bc597','#63a590','#487d7d','#678499','#e5efe5'],
  ['#ecd2a4','#c1bb8c','#a597a0','#817296','#656890','#f1dfee'],
].map(region=>region.map(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))));

export function paintRelief(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    {data, cols, rows, origin, width, depth, water}: ReliefInput) {
  const heights=new Float32Array(cols*rows);
  for(let i=0;i<heights.length;i++) heights[i]=(256*data[4*i]+data[4*i+1])*185/65535-10-water;
  const sample=(x:number,z:number)=>{
    const a=((x-origin)/width+.5)*(cols-1), b=(.5+z/depth)*(rows-1);
    const i=Math.floor(a), j=Math.floor(b), f=a-i, g=b-j;
    const k=i+j*cols;
    return (heights[k]*(1-f)+heights[k+1]*f)*(1-g)+(heights[k+cols]*(1-f)+heights[k+cols+1]*f)*g;
  };
  let seed=92;
  function roll() { seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296; }
  const relief=ctx.createImageData(W,H);
  const deep=[27,83,103], shelf=[51,147,154], surf=[132,206,186], foam=[255,240,189];
  for(let py=0,k=0;py<H;py++) for(let px=0;px<W;px++,k+=4) {
    const x=px*chartWidth/W+west,z=py*chartDepth/H+north;
    const h=sample(x,z);
    const tilt=(sample(x+2,z+2)-sample(x-2,z-2))*.042;
    const ridge=x+Math.sin(z*.048)*13;
    const level=h<1.9?0:h<6?1:h<14?2:h<25?3:h<43?4:5;
    const left=ridge<220?0:1;
    const mix=Math.min(1,Math.max(0,(ridge-(left?298:70))/74));
    const tone=h< -6?deep:h< -2?shelf:h<-.52?surf:h<.24?foam:
      palette[left][level];
    const contour=h>3 && h%9<.32;
    const swell=1+.08*Math.sin(x*.024+z*.08)+.04*Math.sin(x*.05-z*.09);
    const light=(h<0?swell:Math.max(.68,Math.min(1.21,1+tilt)))-(contour?.12:0)+(roll()-.5)*.073;
    for(let n=0;n<3;n++) relief.data[k+n]=(h<.24?tone[n]:tone[n]+(palette[left+1][level][n]-tone[n])*mix)*light;
    relief.data[k+3]=255;
  }
  ctx.putImageData(relief,0,0);
  ctx.lineJoin=ctx.lineCap='round';
  const draw=(path:string,fill:string,stroke='',line=1)=>{
    const p=new Path2D(path);
    if(fill){ctx.fillStyle=fill;ctx.fill(p);}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke(p);}
  };
  // Fine breakers, fir stands and crags; placement follows local elevation.
  for (let row=0;row<chartDepth/7.8;row++) for(let col=0;col<chartWidth/8.5;col++) {
    const x=(col+roll()*.8)*8.5+west,z=(row+roll()*.65)*7.8+north;
    const h=sample(x,z), r=roll();
    ctx.save();
    ctx.translate(u(x),v(z));
    if (h<-.75 && r<.09) {
      draw('M-12 1 Q-6 -3 0 1 Q6 5 12 1','','#a2eee580',1.8);
    } else if (h>30 && r<.098) {
      const scale=.58+r*8;
      ctx.scale(scale,scale);
      draw('M-19 5 -6 -16 0 -26 20 6 7 4 -1 7Z','#778078','#5d6659',1.4);
      draw('M-19 5 0 -26 -4 0Z','#e2c596');
      draw('M-11 -9 0 -26 9 -11 3 -14 -1 -9 -3 -16Z','#fff4d4');
    } else if(h>3 && h<24 && r<.29 && Math.sin(x*.12+Math.sin(z*.12))+.6*Math.cos(z*.18)>.16) {
      const scale=.58+r*2.8;ctx.scale(scale,scale);
      draw('M-7 0 -4 -5 -6 -5 0 -18 6 -6 4 -6 8 0 1 2 1 5 -1 5 -1 2Z',x<112?'#526c42':x>332?'#514d6c':'#275f60');
      draw('M-6 -1 -3 -6 -5 -6 0 -18 -1 -5Z',x<112?'#b5c170':'#87baa3');
    }
    ctx.restore();
  }
}

/** Direction bits go clockwise from north. Only adjacent openings that
 * meet share dye. A disconnected pipe on the right is not a win. */
export const CHANNEL_COLS = 4;
export const CHANNEL_ROWS = 3;
const W=CHANNEL_COLS, H=CHANNEL_ROWS;
export const INLET=W, OUTLET=W*2-1;
export const turns=(tile:number,steps=1)=>((tile<<steps)|(tile>>(4-steps)))&15;

export function traceDye(tiles:readonly number[]) {
  const wet=new Set<number>();
  if(tiles[INLET]&8)wet.add(INLET);
  for (const i of wet) {
    const x=i%W;
    if(i>=W && tiles[i]&1 && tiles[i-W]&4)wet.add(i-W);
    if(x<W-1 && tiles[i]&2 && tiles[i+1]&8)wet.add(i+1);
    if(i<W*(H-1) && tiles[i]&4 && tiles[i+W]&1)wet.add(i+W);
    if(x>0 && tiles[i]&8 && tiles[i-1]&2)wet.add(i-1);
  }
  return {wet, complete:wet.has(OUTLET) && !!(tiles[OUTLET]&2)};
}
export const DYE_PATHS=[
  [4,0,1,5,9,10,6,7],
  [4,5,9,10,6,2,3,7],
  [4,8,9,5,1,2,6,7],
  [4,0,1,5,6,10,11,7],
  [4,8,9,5,6,2,3,7],
];
export function channels(path:readonly number[],random=Math.random) {
  const solved:number[]=Array.from({length:H*W},()=>random()<.5 ? 3 : 5);
  const dir=(d:number)=>d===1?2:d===-1?8:d===W?4:1;
  path.forEach((at,i)=>{
    solved[at]=(i===0?8:dir(path[i-1]-at))|(i===path.length-1?2:dir(path[i+1]-at));
  });
  const tiles=solved.map(m=>turns(m,Math.floor(random()*4)));
  // The source must always need at least one move.
  while(tiles[INLET]&8)tiles[INLET]=turns(tiles[INLET]);
  return {tiles,solved};
}

export function starOrder(size:number,random=Math.random) {
  const pool=[0,1,2,3,4,5];
  const order:number[]=[];
  while(order.length<size && pool.length)order.push(pool.splice(Math.floor(random()*pool.length),1)[0]);
  return order;
}

export function harvest(random=Math.random) {
  const cones=new Set([2+Math.floor(random()*2),6+Math.floor(random()*3)]);
  let last=Math.floor(random()*4);
  return Array.from({length:12},(_,i)=>{
    last=(last+1+Math.floor(random()*3))%4;
    return {lane:last,cone:cones.has(i)};
  });
}
export function needleAt(ms:number,round:number) {
  const leg=1740-round*210;
  return 1-Math.abs((ms/leg)%2-1);
}
export const BAKE_STEPS=[
  {name:'揉面',center:.37, margin:.16,label:'筋度'},
  {name:'刷蜜',center:.71, margin:.135,label:'蜜量'},
  {name:'烘烤',center:.50, margin:.11,label:'火候'},
] as const;

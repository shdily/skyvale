import { citizenObstacles } from '../render/citizens';
import { highCastleFloor, hitsHighCastle } from '../render/highCastleLayout';
import { marketFloor, hitsMarket } from '../render/marketLayout';
import { SETTLEMENTS } from './outerRanges';
import type { CityKey } from './cityGuide';

export type StreetPoint={x:number;z:number};
export function streetHeight(p:StreetPoint) {
  return marketFloor(p.x,p.z)??highCastleFloor(p.x,p.z);
}
export function streetClear(x:number,z:number,pad=.57) {
  if(hitsMarket(x,z,pad)||hitsHighCastle(x,z,pad))return false;
  for(const seat of citizenObstacles)if((seat.x-x)**2+(seat.z-z)**2<(pad+seat.radius)**2)return false;
  return true;
}
export function straightWalk(a:StreetPoint,b:StreetPoint,pad=.54) {
  const dx=b.x-a.x,dz=b.z-a.z;
  const n=Math.ceil(Math.hypot(dx,dz)/.35);
  for(let i=1;i<=n;i++)if(!streetClear(a.x+dx*i/n,a.z+dz*i/n,pad))return false;
  return true;
}

function districtGrid(city:CityKey) {
  const place=SETTLEMENTS.find(s=>s.id===city)!;
  const minX=place.x-place.halfX-3,minZ=place.z-place.halfZ-3;
  const w=place.halfX*2+7,h=place.halfZ*2+7;
  const size=w*h;
  // Static buildings and shopkeepers. Cache only visited cells. Unseen
  // districts do not allocate. The two metre roads are still traversable.
  const solid=new Int8Array(size);
  const costs=new Float32Array(size);
  const parents=new Int32Array(size);
  const xOf=(i:number)=>minX+i%w;
  const zOf=(i:number)=>minZ+Math.floor(i/w);
  const free=(i:number)=>{
    if(!solid[i])solid[i]=streetClear(xOf(i),zOf(i),.62)?1:-1;
    return solid[i]>0;
  };
  function closest(p:StreetPoint){
    const x0=Math.round(p.x)-minX,z0=Math.round(p.z)-minZ;
    let cell=-1,best=12;
    for(let r=0;r<=3;r++){
      for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
        if(Math.max(Math.abs(dx),Math.abs(dz))!==r)continue;
        const x=x0+dx,z=z0+dz;
        if(x<=0||z<=0||x>=w-1||z>=h-1)continue;
        const d=(x+minX-p.x)**2+(z+minZ-p.z)**2,i=z*w+x;
        if(d>=best || !free(i) || !straightWalk(p,{x:x+minX,z:z+minZ},.455))continue;
        cell=i;best=d;
      }
      if(cell>=0)break;
    }
    return cell;
  }
  const offsets=[-1,1,-w,w,-w-1,-w+1,w-1,w+1];
  return (a:StreetPoint,b:StreetPoint):StreetPoint[]=>{
    if(straightWalk(a,b))return [b];
    const start=closest(a),end=closest(b);
    if(start<0||end<0)return [];
    costs.fill(Infinity);
    costs[start]=0;
    parents[start]=-1;
    const heap=[{i:start,f:0,g:0}];
    while(heap.length) {
      const node=heap[0],last=heap.pop()!;
      if(heap.length){
        let k=0;
        while(k*2+1<heap.length){
          let c=k*2+1;
          if(c+1<heap.length && heap[c+1].f<heap[c].f)c++;
          if(last.f<=heap[c].f)break;
          heap[k]=heap[c];k=c;
        }
        heap[k]=last;
      }
      const at=node.i;
      if(at===end){
        const path=[b];
        for(let i=end;i!==-1;i=parents[i])path.push({x:xOf(i),z:zOf(i)});
        // String-pull the route. The same sweep as the walking body keeps
        // the apparent shortcut around a pillar from cutting its corner.
        const result:StreetPoint[]=[];
        let from=a;
        for(let k=path.length-1;k>=0;k--){
          let j=k;
          while(j>0 && straightWalk(from,path[j-1]))j--;
          result.push(path[j]);from=path[j];k=j;
        }
        return result;
      }
      if(node.g>costs[at]+.0001)continue;
      for(let index=0;index<offsets.length;index++) {
        const o=offsets[index],i=at+o,diagonal=index>=4;
        if(i<=w || i>=size-w || i%w===0 || i%w===w-1)continue;
        const cost=node.g+(diagonal?Math.SQRT2:1);
        if(cost>=costs[i]-.0001||!free(i))continue;
        if(diagonal) {
          const side=o>0?w:-w;
          if(!free(at+side)||!free(i-side))continue;
        }
        const dx=Math.abs(xOf(i)-xOf(end)),dz=Math.abs(zOf(i)-zOf(end));
        const score=cost+1.1*(Math.max(dx,dz)+.4142*Math.min(dx,dz));
        costs[i]=cost;
        parents[i]=at;
        let k=heap.length;
        while(k>0) {
          const parent=(k-1)>>1;
          if(heap[parent].f<=score)break;
          heap[k]=heap[parent];k=parent;
        }
        heap[k]={i,g:cost,f:score};
      }
    }
    return [];
  };
}
const grids:Partial<Record<CityKey,ReturnType<typeof districtGrid>>>={};
export function streetRoute(city:CityKey,a:StreetPoint,b:StreetPoint) {
  return (grids[city]??=districtGrid(city))(a,b);
}

import { type Point, STONE, LAMP } from './marketCraft';
import { BOTH, PERGOLAS, type Hall } from './royalParcels';
import { type Ward, polar, lathe, lancet, stone, chalk, gold, copper, amber, ice, blue, tau } from './royalCraft';

/** The second course covers the shoulders of the arches. Both faces and
 * the soffit follow the same curve so the gallery is open from either side. */
export function arcadeVaults({body,detail,compact}:Ward) {
  const n=compact?8:12;
  for(const x of PERGOLAS){
    for(const side of BOTH) {
      const u=x+side*3.6;
      for(const z of [-89,-97,-105]) {
        const point=(i:number,d:number,outset:number):Point=>{
          const a=i*Math.PI/n;
          return [u+d,5.78+(1.08+outset)*Math.sin(a),z-(3.57+outset)*Math.cos(a)];
        };
        for(let i=0;i<n;i++){
          const p=point(i,-.34,0), q=point(i+1,-.34,0);
          const r=point(i+1,.34,0), t=point(i,.34,0);
          body.panel(copper,STONE,p,q,r,t);
          for(const k of BOTH){
            const a=point(i,k*.34,0), b=point(i+1,k*.34,0);
            body.panel(stone,STONE,a,b,[b[0],7.19,b[2]],[a[0],7.19,a[2]]);
            body.panel(i%2?chalk:gold,0,point(i,k*.39,0),point(i+1,k*.39,0),
              point(i+1,k*.39,.21),point(i,k*.39,.21));
          }
        }
        const at=(y:number,v:number):Point=>[u+.416*side,y,z+v];
        for(const k of BOTH)detail.panel(blue,0,at(6.51,2.99*k),at(6.78,3.29*k),
          at(7.05,2.99*k),at(6.78,2.69*k));
      }
    }
    // Three diminishing stained-glass lancets under each gable.
    for(const s of BOTH)for(const j of [-1,0,1]){
      lancet(body,x+j*1.72,8.21,-97+14*s,s===1?0:Math.PI,
        1.17,j===0?2.14:1.01,j===0?amber:ice,false);
    }
  }
}

/** Raised standing seams on the library and observatory roof. The crest
 * rides the actual six ring profile, with the existing finer gilt line
 * sitting between two bronze shoulders when the player approaches. */
export function observatoryCornice({body,detail,compact}:Ward,hall:Hall) {
  const {x,z,h}=hall;
  const big=hall.name==='sanctum', radius=big?13.13:11.63, rise=big?28:16;
  const drum=h+7.15, edges=compact?12:20;
  for(let i=0;i<edges;i++) {
    const t=tau*i/edges;
    const p=(j:number,offset:number,height:number)=>{
      const a=j*Math.PI/12, r=radius*(.08+.92*Math.cos(a));
      const u=(.075+.113*Math.cos(a))*offset;
      return polar(x,drum+.23+rise*Math.sin(a)+height*Math.sin(a),
        z,r+height*Math.cos(a),t+u/r);
    };
    for(let j=0;j<6;j++)for(const side of BOTH){
      body.panel(side>0?gold:copper,0,p(j,side,.018),p(j,0,.183),p(j+1,0,.183),p(j+1,side,.018));
    }
    const a=t+Math.PI/edges, r=radius*Math.cos(Math.PI/edges);
    const tile=(u:number,y:number)=>polar(x,drum+.94+y,z,r+.071,a+u/r);
    detail.panel(amber,LAMP,tile(0,-.55),tile(.33,0),tile(0,.82),tile(-.33,0));
  }
  lathe(body,x,z,edges,[[radius*.97,drum-.43],[radius*1.017,drum-.26],
    [radius*1.017,drum-.067],[radius*.98,drum-.044]],blue);
}

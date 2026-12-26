import { BufferAttribute, DynamicDrawUsage, Mesh } from 'three';
import { Craft, ink, vermilion, type Point } from './marketCraft';

const arms=[
  {period:43200,width:.25,length:1.39,tail:.19,color:ink},
  {period:3600,width:.17,length:1.87,tail:.27,color:ink},
  {period:60,width:.063,length:1.96,tail:.54,color:vermilion},
];
const dials=[[0,1],[1,0],[0,-1],[-1,0]] as const;
const y=14.38,z=-24;

// All four clock faces share one dynamic buffer. The hands only turn in their
// own planes, so the baked normals are valid for every position.
export class MarketClock {
  private readonly attribute:BufferAttribute;
  private seconds=10*3600+8*60+37;
  constructor(batch:(name:string,build:(c:Craft)=>void,casts:boolean)=>Mesh) {
    const mesh=batch('钟楼指针',c=>{
      for(const [i,arm] of arms.entries())for(const [sx,sz] of dials) {
        const point=(u:number,v:number):Point=>[sx*(4.23+i*.028)+sz*u,y+v,z+sz*(4.23+i*.028)-sx*u];
        c.panel(arm.color,0,point(-arm.width/2,-arm.tail),point(arm.width/2,-arm.tail),
          point(arm.width/2,arm.length),point(-arm.width/2,arm.length));
      }
    },false);
    this.attribute=mesh.geometry.getAttribute('position') as BufferAttribute;
    this.attribute.setUsage(DynamicDrawUsage);
    this.place();
    mesh.geometry.computeBoundingSphere();
    // Include the tip of the second hand throughout its whole sweep.
    mesh.geometry.boundingSphere!.center.set(0,y,z);
    mesh.geometry.boundingSphere!.radius=4.82;
  }

  update(dt:number) {
    if(dt<=0)return;
    this.seconds=(this.seconds+dt)%43200;
    this.place();
  }

  private place() {
    let index=0;
    for(let i=0;i<arms.length;i++) {
      const arm=arms[i],t=this.seconds*2*Math.PI/arm.period;
      const sn=Math.sin(t),cs=Math.cos(t);
      const offset=4.23+i*.028;
      for(const [sx,sz] of dials) for(let j=0;j<4;j++){
        const u=arm.width*(j===0||j===3?-.5:.5),v=j<2?-arm.tail:arm.length;
        const across=cs*u+sn*v;
        this.attribute.setXYZ(index++,sx*offset+sz*across,y+cs*v-sn*u,z+sz*offset-sx*across);
      }
    }
    this.attribute.needsUpdate=true;
  }
}

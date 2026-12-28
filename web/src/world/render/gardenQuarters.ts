import type { BufferGeometry, Quaternion } from 'three';
import { Craft } from './marketCraft';

// Emit vegetation straight into 32 m plots. This keeps a distant tree at the
// other end of a street from forcing every tree in that street through the
// GPU. Every position, normal and material ID is retained. The district
// batcher still submits the visible plots together with the buildings.
export class GardenQuarter extends Craft {
  constructor(compact:boolean,private readonly plots:Map<number,Craft>) {
    super(compact);
  }

  override plant(g:BufferGeometry,colour:string,kind:number,x:number,y:number,z:number,
                 w:number,h:number,d:number,ry=0,rotation?:Quaternion) {
    const key=Math.floor((x+16)/32)+64*Math.floor((z+16)/32);
    let target=this.plots.get(key);
    if(!target)this.plots.set(key,target=new Craft(this.compact));
    target.plant(g,colour,kind,x,y,z,w,h,d,ry,rotation);
  }
}

import * as THREE from 'three';
import { CASTLE } from './highCastleLayout';
import { Craft, marketPaint } from './marketCraft';
import { GardenQuarter } from './gardenQuarters';
import { type Ward } from './royalCraft';
import { avenues, outerFort } from './royalFort';
import { cityPlanting } from './royalStreets';
import { streets } from './royalHouses';
import { BOTH, ACADEMY, CONSERVATORY, SANCTUM, SKY, TILT_YARD } from './royalParcels';
import { conservatory } from './royalConservatory';
import { falconry, trainingYard } from './royalTraining';
import { celestial, ceremonialHall, cloisters } from './royalHalls';
import { arcadeVaults, observatoryCornice } from './royalArcades';

interface WardDetail {
  mesh: THREE.Mesh; x:number; z:number; reach:number;
}

// Keep the massing visible on the far side of the city. Smaller inlays,
// book spines and flowers are culled by street as the camera travels.
export class RoyalCity {
  private readonly material:THREE.MeshLambertMaterial;
  private planets!:THREE.Mesh;
  private readonly details:WardDetail[]=[];
  constructor(compact=false) {
    // royalCraft.dome lays a gilded strip on every second meridian.
    this.material=marketPaint(compact?6:10);
  }
  *assemble(parent:THREE.Group,compact:boolean) {
    const plots=new Map<number,Craft>();
    const add=(c:Craft,name:string,shadow:boolean)=>{
      const mesh=new THREE.Mesh(c.finish(),this.material);
      mesh.name=name;
      mesh.castShadow=shadow && !compact;
      mesh.receiveShadow=!compact;
      parent.add(mesh);
      return mesh;
    };
    const ward=(name:string,x:number,z:number,radius:number,build:(w:Ward)=>void)=>{
      const body=new GardenQuarter(compact,plots),detail=new Craft(compact);
      build({body,detail,compact});
      add(body,name,true);
      const mesh=add(detail,name+'·细部',false);
      this.details.push({mesh,x:x+CASTLE.x,z:z+CASTLE.z,reach:radius+(compact?53:88)});
    };
    const ground=new Craft(compact);
    avenues({body:ground,detail:ground,compact});
    add(ground,'王都·环城大道',false);
    yield;
    ward('王都·天翼门',0,67,79,w=>outerFort(w,0));
    yield;
    ward('王都·潮汐书院',ACADEMY.x,ACADEMY.z,27,w=>{
      ceremonialHall(w,{...ACADEMY,cap:'#275698'});
      observatoryCornice(w,ACADEMY);
    });
    yield;
    ward('王都·星辉圣堂',SANCTUM.x,SANCTUM.z,29,w=>{
      ceremonialHall(w,{...SANCTUM,cap:'#9c2744'});
      observatoryCornice(w,SANCTUM);
    });
    yield;
    ward('王都·月廊',0,-98,49,w=>{
      cloisters(w);
      arcadeVaults(w);
    });
    yield;
    ward('王都·琉璃花苑',CONSERVATORY.x,CONSERVATORY.z,28,conservatory);
    yield;
    ward('王都·飞羽台',SKY.x,SKY.z,28,falconry);
    yield;
    ward('王都·曦光练武场',TILT_YARD.x,TILT_YARD.z,28,trainingYard);
    yield;
    const sky=new Craft(compact);
    celestial(sky);
    this.planets=add(sky,'王都·流转星轨',false);
    this.planets.position.set(SANCTUM.x,14.45,SANCTUM.z);
    this.planets.userData.dynamicMatrix=true;
    for(const side of BOTH){
      yield;
      const flank=side===1?'东':'西';
      ward('王都·'+flank+'墙',side*114,-13,115,w=>outerFort(w,side));
      yield;
      const district=(w:Ward,north:boolean)=>{
        streets(w,side,north);
        cityPlanting(w,side,north);
      };
      ward('王都·'+flank+'街',side*68,56,71,w=>district(w,false));
      yield;
      ward('王都·'+flank+'驿',side*70,-64,76,w=>district(w,true));
    }
    for(const plot of plots.values()) {
      yield;
      add(plot,'王都·林荫',true);
    }
  }
  get streamPaint() { return this.material; }

  streamBinding(group: THREE.Group) {
    return {
      planets: group.children.indexOf(this.planets),
      details: this.details.map(({mesh,x,z,reach}) => ({ index:group.children.indexOf(mesh), x,z,reach })),
    };
  }

  bindStream(group: THREE.Group, data: ReturnType<RoyalCity['streamBinding']>) {
    this.planets = group.children[data.planets] as THREE.Mesh;
    for (const {index,x,z,reach} of data.details) {
      this.details.push({mesh:group.children[index] as THREE.Mesh,x,z,reach});
    }
  }

  update(dt:number,feet?:THREE.Vector3){
    if(dt>0)this.planets.rotation.y+=dt*.25;
    if(!feet)return;
    for(const p of this.details)p.mesh.visible=(p.x-feet.x)**2+(p.z-feet.z)**2<=p.reach*p.reach;
  }
  dispose(){
    this.material.dispose();
    this.details.length=0;
  }
}

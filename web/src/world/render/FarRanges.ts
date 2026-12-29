import * as THREE from 'three';
import { FAR_SITES } from '../graph/outerRanges';
import type { HeightAt } from './renderedGround';
import { marketPaint } from './marketCraft';
import { ScenicBatch, ScenicPlan } from './farScenery';
import { dressPolarFirs } from './painterly/polarFirPaint';
import { iceArch, observatory, snowGrove, whaleFjord } from './polarReach';
import { mushroomForest, pagoda, lotusBay, redSails } from './southernCays';

const vistas={
  'snow-lanterns':snowGrove, 'polar-orbit':observatory,
  'whale-fjord':whaleFjord, 'ice-arch':iceArch,
  'glow-cap':mushroomForest, 'silk-pagoda':pagoda,
  'lotus-bay':lotusBay, 'red-sails':redSails,
};

export class FarRanges {
  readonly group=new THREE.Group();
  private readonly material=marketPaint();
  private readonly regions;
  readonly obstacles;
  constructor(ground:HeightAt,private readonly compact:boolean) {
    this.group.name='far-ranges';
    this.regions=FAR_SITES.map(site=>{
      const plan=new ScenicPlan(site,ground);
      vistas[site.id](plan);
      return {plan,scene:null as ScenicBatch|null};
    });
    this.obstacles=this.regions.flatMap(r=>r.plan.solids);
  }
  update(dt:number,feet:THREE.Vector3) {
    const range=this.compact?218:290;
    for(const entry of this.regions){
      const {site}=entry.plan;
      const d=(feet.x-site.x)**2+(feet.z-site.z)**2;
      if(!entry.scene && d<range*range){
        entry.scene=new ScenicBatch(entry.plan,this.compact,this.material);
        dressPolarFirs(entry.scene);
        this.group.add(entry.scene.group);
      }
      if(!entry.scene)continue;
      if(d>(range+52)**2) {
        this.group.remove(entry.scene.group);
        entry.scene.dispose();
        entry.scene=null;
      } else {
        entry.scene.group.visible=d<(range+18)**2;
        if(entry.scene.group.visible)entry.scene.update(dt,feet.y,feet);
      }
    }
  }
  dispose(){
    for(const entry of this.regions){
      entry.scene?.dispose();
      entry.scene=null;
    }
    this.group.clear();
    this.material.dispose();
  }
}

import * as THREE from 'three';
import { Craft, marketPaint } from './marketCraft';
import { CourtBuilder, windStone } from './painterly/windStone';
import { cloudPalace, spiralBeacon } from './horizonMasonry';
import { treeSanctuary } from './treeSanctuary';

// World-space positions, beyond the western and northern travel boundaries.
// No camera-following backdrop: obstruction, aerial perspective and parallax
// must agree for the walking camera, the flight camera and water reflections.
export const WEST_PALACE = [-657,0,-7] as const;
export const WEST_BEACON = [-650,0,-250] as const;
export const WEST_GARDEN = [-636,0,-133] as const;
export const NORTH_BEACON = [965,39,-767] as const;
export const NORTH_GARDEN = [340,164,-763] as const;
type Position=readonly [number,number,number];

export class CrownHorizon {
  readonly group=new THREE.Group();
  private readonly stone=windStone();
  private readonly foliage=marketPaint();
  private readonly geometry=new Set<THREE.BufferGeometry>();

  constructor(compact:boolean) {
    this.group.name='远山与浮庭';
    const place=(mesh:THREE.Mesh,position:Position,turn=0,scale=1)=>{
      mesh.position.set(...position);
      mesh.rotation.y=turn;
      mesh.scale.setScalar(scale);
      mesh.castShadow=false;
      mesh.receiveShadow=true;
      mesh.updateMatrix();
      mesh.matrixAutoUpdate=false;
      this.group.add(mesh);
      this.geometry.add(mesh.geometry);
    };
    const palace=new CourtBuilder();
    cloudPalace(palace,compact);
    place(palace.mesh(this.stone,'云端古堡'),WEST_PALACE,Math.PI/2);

    const beacon=new CourtBuilder();
    spiralBeacon(beacon,compact);
    const tower=beacon.mesh(this.stone,'螺旋白塔');
    place(tower,WEST_BEACON);
    const north=tower.clone();
    north.name='北境·螺旋白塔';
    place(north,NORTH_BEACON,Math.PI,1.24);

    const garden=new CourtBuilder(), c=new Craft(compact);
    treeSanctuary(garden,c);
    const tree=new THREE.Mesh(c.finish(),this.foliage);
    tree.name='浮庭·云中巨树';
    for(const source of [garden.mesh(this.stone,'浮庭·鎏金圣殿'),tree]){
      place(source,WEST_GARDEN);
      const twin=source.clone();
      twin.name='北境·'+source.name;
      place(twin,NORTH_GARDEN,-1.34,1.14);
    }
  }

  dispose(){
    this.group.removeFromParent();
    this.group.clear();
    for(const g of this.geometry)g.dispose();
    this.geometry.clear();
    this.stone.dispose();
    this.foliage.dispose();
  }
}

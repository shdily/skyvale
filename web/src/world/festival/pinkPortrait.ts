import * as THREE from 'three';
import { getGroundContactAoTexture } from '../render/pbrMaterials';
import type { WorldRefs } from '../WorldPage';
import { CANAL, HALL_GATE, MOON, POST, THRONE, type Show } from './pinkRules';

// The normal follower owns animation, grounding, scale and posture. Only
// reserve a place for it in composed shots. In particular the orbit of the
// lead dancer must never sweep the animal around the dance floor.
export class PinkPortrait {
  private readonly spot=new THREE.Vector3();
  private readonly scratch=new THREE.Vector3();
  private readonly matrix=new THREE.Matrix4();
  private readonly ink=new THREE.MeshBasicMaterial({
    map:getGroundContactAoTexture(),color:0x443658,opacity:.68,transparent:true,
    depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
  });
  readonly contacts=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),this.ink,3);
  private aiming=false;
  private angle=0;
  private count=0;

  constructor(private readonly world:WorldRefs){
    this.contacts.name='court-contact';
    this.contacts.frustumCulled=false;
    this.contacts.renderOrder=1;
    this.contacts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.contacts.count=0;
  }
  private get partner(){
    return this.world.foundationEquipped?this.world.foundation:this.world.modelCompanion;
  }
  private stand(x:number,z:number,yaw:number){
    const owner=this.world.adventurer.group;
    this.spot.set(x,owner.position.y,z);
    owner.worldToLocal(this.spot);
    this.angle=yaw-owner.rotation.y;
    this.aiming=true;
    return this.spot;
  }
  reserve(show:Show,stop:number,close:boolean){
    this.aiming=false;
    const {body}=this.partner;
    const margin=Math.max(0,body.radius-.8);
    if(show==='crown')return this.stand(-2.07-margin,-17.24+margin,2.34);
    if(show==='sky')return this.stand(2.2+margin,-19.78,-.13);
    if(show==='waltz')return this.stand(3.15+margin,-26.64,-.74);
    if(show!=='view')return;
    switch(stop){
      case MOON:return this.stand(46.36,close?33.64+margin:31.03+margin,-1.87);
      case THRONE:return this.stand(2.85+margin,3.96,-.32);
      case HALL_GATE:return this.stand(-2.3-margin,36.2,.22);
      case CANAL:return this.stand(-35.72,12.02-margin,-1.33);
      case POST:return this.stand(36.82,16.23+margin,1.27);
    }
  }

  private footprint(x:number,z:number,base:number,width:number,depth:number,yaw=0){
    this.matrix.makeRotationY(yaw);
    this.matrix.scale(this.scratch.set(width,1,depth));
    this.matrix.setPosition(x,base+.026,z);
    this.contacts.setMatrixAt(this.count++,this.matrix);
  }
  update(prince:THREE.Object3D,hall:boolean,worn:boolean,princeSeated=false){
    const {group,body}=this.partner,actor=this.world.adventurer.group;
    if(this.aiming && group.visible){
      group.rotation.y=this.angle;
      group.updateWorldMatrix(true,false);
    }
    const base=hall?.01:0;
    this.count=0;
    if(!princeSeated){
      prince.getWorldPosition(this.scratch);
      this.footprint(this.scratch.x,this.scratch.z,base,1.02,.82);
    }
    // No floating planes on a staircase or against the underside of a balcony.
    if(!this.world.cruise.jumping&&(!hall||(Math.abs(actor.position.x)<18.5&&actor.position.y<.2))){
      const p=actor.position;
      this.footprint(p.x,p.z,base,worn?1.48:1.18,worn?1.32:.92);
    }
    if(group.visible&&!body.hover){
      const p=group.getWorldPosition(this.scratch);
      if((!hall||Math.abs(p.x)<18.5)&&Math.abs(p.y-base)<.45)
        this.footprint(p.x,p.z,base,Math.min(2.55,body.radius*2.34),
          Math.min(3.63,body.front+body.back),actor.rotation.y+group.rotation.y);
    }
    this.contacts.count=this.count;
    this.contacts.instanceMatrix.needsUpdate=true;
  }
  dispose(){
    this.contacts.removeFromParent();
    this.contacts.geometry.dispose();
    this.ink.dispose();
    this.contacts.dispose();
  }
}

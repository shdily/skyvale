import { expandedSpeciesById } from '../rpg/petStats';
import { Color, Group, Mesh, ShaderMaterial, type Object3D } from 'three';
import { FieldRig } from './roamingRig';
import { acquireHd } from '../nodes/hdActors';
import { getHdModel } from '../nodes/assetRegistry';
import type { HeightAt } from './renderedGround';
import { bird, butterfly } from './roamingFlight';
import { flower, golem } from './roamingGarden';
import { frog, snail } from './roamingPools';
import { shell, crab, jelly } from './roamingCoast';
import { fox, mouse } from './roamingWoodland';
import { shoal } from './roamingShoal';

export interface RoamingModel {
  readonly mesh: Object3D;
  readonly range: number;
  readonly shadow: number;
  readonly crest: number;
  readonly aquatic: boolean;
  readonly shown?: () => boolean;
  pose(time: number, alert: number, dt?: number, distance?: number, speed?: number, startled?: boolean): void;
  dispose(): void;
}

/** A single source material can feed several primitives in both HD levels.
 * Only instance uniforms change. The source texture and world references
 * remain identical on both sides of a LOD transition. */
export function tintWildActor(root:Object3D) {
  const painted=new Set<ShaderMaterial>();
  root.traverse(node=>{
    if(!(node instanceof Mesh))return;
    for(const material of Array.isArray(node.material)?node.material:[node.material]){
      if(!(material instanceof ShaderMaterial)||painted.has(material))continue;
      const {diffuse,emissive}=material.uniforms;
      if(!(diffuse?.value instanceof Color))continue;
      painted.add(material);
      diffuse.value=diffuse.value.clone().multiply(new Color(1.44,.74,1.12));
      if(emissive?.value instanceof Color)emissive.value=emissive.value.clone().add(new Color(.10,.027,.05));
    }
  });
}

export function createRoamingModel(id:string,compact=false, ground?: HeightAt, shiny=false):RoamingModel {
  const species=expandedSpeciesById(id);
  if(!species)throw new Error('Missing field species '+id);
  const aquatic=species.shape==='fish'||species.shape==='shark';
  const pack = getHdModel(id);
  if (pack) {
    const mesh = new Group();
    mesh.name = species.name;
    mesh.userData.dynamicMatrix = true;
    const actor = acquireHd(id,mesh)!;
    let disposed=false;
    if(shiny)void actor.ready.then(()=>{if(!disposed)tintWildActor(actor.root);},()=>{ /* HD barrier reports errors. */ });
    const flies = pack.rig === 'winged';
    const swims = pack.rig === 'aquatic' || pack.rig === 'serpentine';
    // A hovering creature can play a grounded clip such as look/startle.
    // Sampling the actual floor masks ground contact during those poses.
    actor.setGroundSampler(ground);
    let cadence=1;
    const has = (name:string) => pack.clips.includes(name);
    return {
      mesh, aquatic, crest:pack.heightM+(flies?.79:0), range:flies ? 1.3 : swims ? .28 : .62,
      shadow:Math.max(.13,pack.heightM * (flies ? .6 : .86)),
      shown: () => actor.root.visible,
      pose(time,alert,dt = 0,distance,speed = 0,startled = false) {
        const phase = time % 17;
        const clip = startled && has('startle') ? 'startle'
          : alert > .54 && has('look') ? 'look'
          : flies ? phase < 2 ? 'glide' : 'fly'
          : swims ? 'swim' : speed > .04 ? 'walk'
          : phase < 4 && has('sniff') ? 'sniff' : phase > 13 && has('nap') ? 'nap' : 'idle';
        if (flies) actor.root.position.y = .65 + .12*Math.sin(time*1.5);
        const swimming=clip==='swim', airborne=clip==='fly'||clip==='glide';
        const rate=swimming ? .78+Math.min(.72,speed*1.75)
          : airborne ? .82+Math.min(.53,speed*.40) : 1;
        cadence+=(rate-cadence)*(1-Math.exp(-dt*7));
        actor.update(airborne||swimming ? dt*cadence : dt,clip,distance,speed);
      },
      dispose: () => {disposed=true;actor.release();},
    };
  }
  const m=new FieldRig(species,compact);
  switch(species.shape) {
    case 'bird': bird(m); break;
    case 'bug': butterfly(m); break;
    case 'sprout': case 'wisp': flower(m); break;
    case 'golem': golem(m); break;
    case 'frog': frog(m); break;
    case 'snail': snail(m); break;
    case 'crab': crab(m); break;
    case 'jelly': jelly(m); break;
    case 'fish': case 'shark': shoal(m); break;
    case 'shell': shell(m); break;
    case 'fox': fox(m); break;
    case 'mouse': case 'crystal': mouse(m); break;
    default: throw new Error('Unknown field silhouette '+species.shape);
  }
  const model=m.finish(), geometry=model.mesh.geometry;
  if(shiny){
    // RGB belongs to FieldRig's shared geometry cache. Recolour a private
    // attribute once, keeping the original dark outlines and ivory markings.
    const rgb=geometry.getAttribute('color').clone();
    for(let i=0;i<rgb.count;i++){
      const r=rgb.getX(i),g=rgb.getY(i),b=rgb.getZ(i);
      rgb.setXYZ(i,.78*b+.22*r,.84*r+.16*g,.8*g+.2*b);
    }
    geometry.setAttribute('color',rgb);
  }
  geometry.computeBoundingBox();
  const lift=species.shape==='bird'||species.shape==='bug'?.81:
    species.shape==='sprout'||species.shape==='wisp'? .31:0;
  const crest=m.size*(geometry.boundingBox!.max.y+lift);
  return { ...model, aquatic, crest };
}

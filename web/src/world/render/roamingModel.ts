import { expandedSpeciesById, type ExpandedSpecies } from '../rpg/petStats';
import { Color, Group, Mesh, ShaderMaterial, type Object3D } from 'three';
import { FieldRig, type FieldGesture, type SwimLine } from './roamingRig';
import type { RoamingSupport } from './roamingSupport';
import { acquireHd, type HdHandle } from '../nodes/hdActors';
import { getHdModel } from '../nodes/assetRegistry';
import type { HeightAt } from './renderedGround';
import { bird, butterfly } from './roamingFlight';
import { flower, golem } from './roamingGarden';
import { frog, snail } from './roamingPools';
import { shell, crab, jelly } from './roamingCoast';
import { fox, mouse } from './roamingWoodland';
import { shoal } from './roamingShoal';
import { buildHighlands } from './roamingHighlands';
import { buildExotics } from './roamingExotics';

export interface RoamingModel {
  readonly mesh: Object3D;
  readonly hd?: HdHandle;
  readonly range: number;
  /** Multiply by mesh.scale.x once for the projected ground radius. */
  readonly shadow: number;
  /** Rest height, then current body and crown offsets from the root, in metres. */
  readonly heightM: number;
  readonly centerY: number;
  readonly crest: number;
  readonly aquatic: boolean;
  readonly airborne?: boolean;
  support?: RoamingSupport;
  waterline?: SwimLine;
  readonly shown?: () => boolean;
  pose(time: number, alert: number, dt?: number, distance?: number, speed?: number, startled?: boolean,
    gesture?: FieldGesture, following?: boolean): void;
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
  const heightM=species.height;
  const pack = getHdModel(id);
  if (pack) {
    const mesh = new Group();
    mesh.name = species.name;
    mesh.userData.dynamicMatrix = true;
    const scale=heightM/pack.heightM;
    mesh.scale.setScalar(scale);
    const actor = acquireHd(id,mesh)!;
    let disposed=false;
    if(shiny)void actor.ready.then(()=>{if(!disposed)tintWildActor(actor.root);},()=>{ /* HD barrier reports errors. */ });
    const flies = pack.rig === 'winged';
    const swims = pack.rig === 'aquatic' || pack.rig === 'serpentine';
    // A hovering creature can play a grounded clip such as look/startle.
    // Sampling the actual floor masks ground contact during those poses.
    actor.setGroundSampler(ground);
    let cadence=1,lift=0,previous='',settle=0,lastStride='walk',rest=0;
    const has = (name:string) => pack.clips.includes(name);
    return {
      mesh,hd:actor,aquatic,heightM,range:flies ? 1.3 : swims ? .28 : .62,
      get centerY(){return lift+heightM*.5;},
      get crest(){return lift+heightM;},
      shadow:pack.heightM * (flies ? .6 : .86),
      shown: () => actor.root.visible,
      pose(time,alert,dt = 0,distance,speed = 0,startled = false,gesture,following = false) {
        const phase = time % 17;
        rest = following && speed<=.04 ? rest+dt : 0;
        const arrival = gesture?.action==='shake' || gesture?.action==='startle';
        // The three hand cues have distinct beats. Drive their native clips
        // from the same clock as the hand, including interrupted/reduced play.
        const care = gesture?.action==='pet' ? 'look' : gesture?.action==='feed' ? 'sniff'
          : gesture?.action==='highFive' ? 'startle' : undefined;
        const clip = care && has(care) ? care
          : gesture?.action==='shake' && has('shake') ? 'shake'
          : (startled || arrival) && has('startle') ? 'startle'
          : alert > .54 && has('look') ? 'look'
          : flies ? phase < 2 ? 'glide' : 'fly'
          : swims ? 'swim' : following && speed > heightM*(previous==='run'?1.4:1.8) && has('run') ? 'run'
          : speed > .04 ? 'walk' : following && rest<.72 ? 'idle'
          : phase < 4 && has('sniff') ? 'sniff' : phase > 13 && has('nap') ? 'nap' : 'idle';
        if (flies) {
          lift=.65+.12*Math.sin(time*1.5);
          actor.root.position.y=lift/scale;
        } else if (aquatic && this.waterline) {
          // The mesh is the stable, metre-scaled surface anchor. Keep the
          // skinned body, capture reticle and crown on the same dive arc.
          lift=this.waterline.bottom;
          actor.root.position.y=lift/scale;
          actor.root.rotation.x=this.waterline.pitch;
        }
        const swimming=clip==='swim', airborne=clip==='fly'||clip==='glide';
        const rate=swimming ? .78+Math.min(.72,speed*1.75)
          : airborne ? .82+Math.min(.53,speed*.40) : 1;
        cadence+=(rate-cadence)*(1-Math.exp(-dt*7));
        // Let both feet leave the previous stance before asking the shared
        // ground solver to lock their next landing.
        const gait = clip==='run' || clip==='walk';
        const cursor = gesture && clip===care ? gesture.phase
          : following && gait && previous!==clip && (pack.rig==='biped' || clip==='run') ? .46 : undefined;
        // Compact bipeds carry both feet through the air together. Finish
        // their last step with the toes under the hips before the idle
        // crossfade. Mid-swing follows the support fractions in HdMotion.
        const stopping = following && clip==='idle' && pack.rig==='biped';
        if (stopping && (previous==='walk' || previous==='run')) {
          settle = .13;
          lastStride = previous;
        }
        // Enter idle on the advancing tick that ends the stride. Otherwise
        // a paused re-sample can switch clips with no time for the landing.
        settle = stopping ? Math.max(0, settle-dt) : 0;
        previous = clip;
        if (settle > 0) {
          const center = lastStride==='walk' ? .71875 : .65625;
          actor.update(dt,lastStride,distance,0,.46+(center-.46)*(1-settle/.13));
          return;
        }
        actor.update(airborne||swimming ? dt*cadence : dt,clip,distance,speed,cursor);
      },
      dispose: () => {disposed=true;actor.release();},
    };
  }
  return finishFieldRig(buildFieldRig(species,compact),shiny);
}

/** Only the bone tree and CPU vertex lists exist at this boundary. Dropping a
 * draft cannot strand a material, a skeleton texture or an HD actor lease. */
export function draftFieldModel(id:string,compact:boolean,shiny=false) {
  const species=expandedSpeciesById(id);
  if(!species)throw new Error('Missing field species '+id);
  const rig=buildFieldRig(species,compact);
  return () => finishFieldRig(rig,shiny);
}

function buildFieldRig(species:ExpandedSpecies,compact:boolean) {
  const m=new FieldRig(species,compact);
  if(!buildHighlands(m) && !buildExotics(m)) switch(species.shape) {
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
  return m;
}

function finishFieldRig(m:FieldRig,shiny:boolean):RoamingModel {
  const aquatic=m.species.shape==='fish'||m.species.shape==='shark';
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
  // Preserve the rig's live centre and crown getters as flight altitude changes.
  return Object.assign(model,{aquatic});
}

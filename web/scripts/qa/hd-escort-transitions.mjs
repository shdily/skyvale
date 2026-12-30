#!/usr/bin/env node
// CPU only. Supply --pack <directory> to include both installed flight and
// swimming LODs. The tests never read texture pixels or create a renderer.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import ts from 'typescript';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const {values} = parseArgs({options:{pack:{type:'string'},root:{type:'string'}}});
const local = fileURLToPath(new URL('../../',import.meta.url));
const base = resolve(values.root ?? local);
const cache = new Map();
let fixture;
const stubs = {
  three:T,
  './assetRegistry':{getHdModel:()=>fixture.model},
  './hdActors':{acquireHd(_id,parent){parent.add(fixture.handle.root);return fixture.handle;}},
  '../render/painterly/figure':{figurePaint:()=>new T.MeshBasicMaterial()},
  '../render/lodgeSites':{guideLodgeCompanion(){},nearLodge(){}},
  '../rpg/evolution':{evolutionStageView:()=>({stage:0})},
  './hdPetForm':{setHdPetForm(){}},
  '@/scene3d/shared/studioKit':{disposeSubtree(){}},
};
function load(name) {
  if (cache.has(name)) return cache.get(name);
  const root = ['ModelCompanion','PetPortrait'].includes(name) ? local : base;
  const source = readFileSync(resolve(root,'src/world/nodes',name+'.ts'),'utf8');
  const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const target = {};
  cache.set(name,target);
  const real = ['./partnerContact','./partnerActions','./partnerReactions','./CompanionRoam','./PetPortrait','./FlightSeat','./hdAirPose'];
  new Function('exports','require',js)(target,id=>stubs[id] ?? (real.includes(id) ? load(id.slice(2)) : {}));
  return target;
}
const { ModelCompanion } = load('ModelCompanion');
const { HdPet } = load('PetPortrait');
const { HdMotion,HdPose } = load('hdMotion');
const { getPartnerContact,onPartnerContact } = load('partnerContact');
const { PARTNER_ACTION_SECONDS } = load('partnerActions');
const dt = 1/60, v = ()=>new T.Vector3();
const summary = {formations:0,levels:0,landings:0,contacts:0,cancelled:0,maxStep:0,maxHoverStep:0,
  maxScale:0,maxLanding:0,maxReducedLandingM:0,maxTip:0,staleContact:0,maxLiftError:0};

function formation(reduced, phone, grounded) {
  const controller = new ModelCompanion(), owner = new T.Group();
  owner.add(controller.group);
  controller.group.visible = true;
  const calls = [];
  const h = {root:new T.Group(),update:(elapsed,clip,_d,_speed,phase)=>calls.push({elapsed,clip,phase})};
  const model = {heightM:.68,rig:grounded?'quadruped':'winged',clips:['idle','fly','glide']};
  const pet = controller.actor = new HdPet(h,model);
  const floor = {sampleVisualGround:()=>0};
  controller.update(0,false,reduced,phone,undefined,0,floor);
  const rest = controller.group.position.clone(), startScale = controller.group.scale.x;
  // This fixture has no evolution. The same metre-scale body must be
  // present while wading, taking off, gliding and landing on both devices.
  const baseScale = new T.Vector3(1,1,1);
  const sameSize = () => assert(controller.group.scale.distanceTo(baseScale)<1e-6,
    'escort changed its physical size');
  sameSize();
  for (const depth of [.1,.5,.53,.53,0]) {
    controller.update(0,false,reduced,phone,undefined,0,floor,depth);
    sameSize();
    const error = Math.abs(controller.group.position.y-rest.y-.58*depth);
    assert(error<1e-6,'wading did not lift the companion exactly once');
    summary.maxLiftError = Math.max(summary.maxLiftError,error);
  }
  for (const flying of [true,false]) {
    for (let i=0;i<36;i++) {
      const prev = controller.group.position.clone(), scale = controller.group.scale.x;
      controller.update(dt,flying,reduced,phone,undefined,flying?6:0,floor);
      sameSize();
      const airTime = h.root.userData.hdAirTime;
      if (grounded && flying) assert(Math.abs(airTime-(i+1)*dt)<1e-6, 'lost lift-off time');
      else assert.equal(airTime,undefined,'stale land-rig flight pose');
      const step = prev.distanceTo(controller.group.position), change = Math.abs(scale-controller.group.scale.x);
      assert(step < (grounded ? .20 : .13) && change < .09,'abrupt formation change');
      summary.maxStep = Math.max(summary.maxStep,step);
      if (!grounded) summary.maxHoverStep = Math.max(summary.maxHoverStep,step);
      summary.maxScale = Math.max(summary.maxScale,change);
    }
    if (flying) assert(controller.group.position.x>1.55 && controller.group.scale.x===startScale);
    else if (reduced) {
      assert(controller.group.position.distanceTo(rest)<1e-6);
      assert.equal(controller.group.scale.x,startScale);
      assert.equal(calls.at(-1).elapsed,0,'idle clock did not stop');
    }
  }
  if (!grounded) {
    const roam = {activity:'following',pace:0};
    for (const speed of [2,6]) {
      pet.update(dt,reduced,roam,speed,false);
      pet.update(dt,reduced,roam,speed,true);
      const expected = speed===2?'fly':'glide';
      for (let i=0;i<120;i++) {
        pet.update(dt,reduced,roam,i%2?3.9:4.1,true);
        assert.equal(calls.at(-1).clip,expected,'flutter at cruise threshold');
      }
      for (let i=0;i<24;i++) pet.update(dt,reduced,roam,speed===2?6:2,true);
      assert.notEqual(calls.at(-1).clip,expected,'sustained speed did not change gait');
    }
  }
  summary.formations++;
}
for (const reduced of [false,true]) for (const phone of [false,true]) {
  for (const ground of [false,true]) formation(reduced,phone,ground);
}

async function installed(pack) {
  const {models} = JSON.parse(readFileSync(resolve(pack,'pack-manifest.json'),'utf8'));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(parser=>({name:'CPU_escort',beforeRoot(){
    for (const mesh of parser.json.meshes) for (const primitive of mesh.primitives) delete primitive.material;
  }}));
  for (const model of models) {
    if (model.kind!=='pet' || !['winged','aquatic'].includes(model.rig)) continue;
    for (const spec of [model.lod0,model.lod1]) {
      const path = resolve(pack,spec.url),rel = relative(pack,path);
      assert(!rel.startsWith('..') && !isAbsolute(rel));
      const data = readFileSync(path);
      assert.equal(data.length,spec.bytes);
      assert(createHash('sha256').update(data).digest('hex')===spec.sha256);
      const {scene,animations} = await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.length),'');
      const motion = new HdMotion(model,animations,scene), pose = new HdPose(scene,animations);
      const handle = {root:scene,socket:()=>undefined,release(){pose.dispose();scene.removeFromParent();},
        update(elapsed,clip,_distance,speed,phase){
          const scale=controller.group.scale;
          assert(scale.x===1 && scale.y===1 && scale.z===1,'HD base form resized');
          assert.equal(controller.body.height,model.heightM,'HD rest height differs from the pack');
          motion.advance(elapsed,clip,model.heightM,speed,phase);
          pose.sample(motion,elapsed);
        }};
      fixture={model,handle};
      const controller = new ModelCompanion(), player = new T.Group();
      player.add(controller.group);
      controller.setSpecies({id:model.entityId});
      const wing = model.rig==='winged';
      const tip = scene.getObjectByName(wing?'socket_wing_tip_l':'socket_wake');
      assert(tip);
      const localTip = ()=>scene.worldToLocal(tip.getWorldPosition(v()));
      for (const reduced of [false,true]) {
        for (const speed of [3,6]) {
          for(let i=0;i<24;i++) controller.update(dt,true,reduced,false,undefined,speed);
          const gait = motion.name;
          for(let i=0;i<40;i++) {
            const p = localTip();
            controller.update(dt,true,reduced,false,undefined,i%2?3.9:4.1);
            assert.equal(motion.name,gait);
            const step = localTip().distanceTo(p)/model.heightM;
            assert(step<.18,'tip jumped at cruise threshold');
            summary.maxTip = Math.max(summary.maxTip,step);
          }
          const p = localTip();
          controller.update(dt,false,reduced);
          const step = localTip().distanceTo(p)/model.heightM;
          assert(step<.16,'abrupt landing');
          summary.maxLanding = Math.max(summary.maxLanding,step);
          if (reduced) {
            summary.maxReducedLandingM = Math.max(summary.maxReducedLandingM,step*model.heightM);
            assert(step<.04,'reduced stop skipped its fade');
          }
          summary.landings++;
          for(let i=0;i<24;i++)controller.update(dt,false,reduced);
          if (reduced) {
            const before = localTip();
            controller.update(dt,false,true);
            assert(before.distanceTo(localTip())<1e-7,'resting wing drift');
          }
        }
        for (const action of ['pet','feed','highFive']) {
          const depth = .50;
          player.position.y = -depth;
          controller.update(dt,false,reduced,false,undefined,0,undefined,depth);
          assert(controller.interactWithPlayer(action,player));
          let published;
          onPartnerContact(controller.group,()=>{
            const mark = getPartnerContact(controller.group);
            published = mark.target.localToWorld(mark.point.clone());
          });
          for(let i=1;i<=20;i++){
            controller.update(PARTNER_ACTION_SECONDS[action]/40,false,reduced,false,undefined,0,undefined,depth);
            if (i<11) continue;
            assert(published);
            const mark = getPartnerContact(controller.group);
            const record = controller.group.userData.partnerContact;
            const current = mark.target.getVertexPosition(record.vertex,v());
            mark.target.localToWorld(current);
            const error = published.distanceTo(current);
            assert(error<1e-5,'animal moved after arm solve');
            summary.staleContact = Math.max(summary.staleContact,error);
            summary.contacts++;
          }
          controller.cancelInteraction();
          assert(!controller.partnerAction && controller.partnerPhase===null);
          assert(!getPartnerContact(controller.group) && !controller.group.userData.partnerContact);
          onPartnerContact(controller.group);
          controller.update(dt,false,reduced);
          assert(!controller.partnerAction && !getPartnerContact(controller.group));
          summary.cancelled++;
          player.position.y=0;
        }
      }
      controller.dispose();
      summary.levels++;
    }
  }
  assert(summary.levels>0 && summary.landings && summary.contacts);
}
if (values.pack) await installed(resolve(values.pack));
console.log(JSON.stringify(summary,(_,x)=>typeof x==='number'?+x.toFixed(7):x));

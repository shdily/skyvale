// Exercise the same joint hierarchy after each costume swap, including the
// transition from ground stride to flight, swim and landing.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createWorldServer} from './world-test-server.mjs';
const server = await createWorldServer();
try {
  const {PlayerAdventurer} = await server.ssrLoadModule('/world/nodes/PlayerAdventurer.ts');
  const {prepareTraveller, dressTraveller, releaseResidentMeshCache, travellerGeometry} =
    await server.ssrLoadModule('/world/nodes/art/travellerMesh.ts');
  const {TRAVELLERS} = await server.ssrLoadModule('/world/rpg/travellers.ts');
  const {PARTNER_ACTION_SECONDS} = await server.ssrLoadModule('/world/nodes/partnerActions.ts');
  const {PartnerReactions} = await server.ssrLoadModule('/world/nodes/partnerReactions.ts');
  const {getPartnerContact} = await server.ssrLoadModule('/world/nodes/partnerContact.ts');
  const {ModelCompanion} = await server.ssrLoadModule('/world/nodes/ModelCompanion.ts');
  const {MODEL_COMPANIONS} = await server.ssrLoadModule('/world/rpg/modelCompanions.ts');
  // All town cuts must be dressable before any player outfit has been loaded.
  const paint = new THREE.MeshLambertMaterial({vertexColors:true});
  const heads = new Set();
  const point = new THREE.Vector3();
  let residentParts = 0;
  for (const look of TRAVELLERS.filter(t => t.id !== 'alder')) {
    const root = new THREE.Group();
    const rig = dressTraveller(root, look.id, paint, {...look});
    assert.throws(() => travellerGeometry(look.id, 'head'), /prepareTraveller/);
    for (const joint of ['head','eyes','lids','mouth','forearm_l','forearm_r','ankle_l','ankle_r']) {
      assert(rig[joint].children.some(part => part.isMesh), look.id+' missing '+joint);
    }
    heads.add(rig.head.children.find(part => part.isMesh).geometry.attributes.position.array);
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root, true);
    assert(Math.abs(bounds.min.y) < .001 && bounds.max.y > 2 && bounds.max.y < 2.5, look.id+' resident bounds');
    root.traverse(part => {
      if (!part.isMesh) return;
      const g = part.geometry;
      const {position,normal,color,uv} = g.attributes;
      for (const attribute of [position,normal,color,uv]) {
        assert.equal(attribute.count, position.count);
        assert(attribute.array.every(Number.isFinite));
      }
      for (let i=0; i<normal.count; i++) {
        assert(Math.abs(point.fromBufferAttribute(normal,i).lengthSq()-1) < .0001);
      }
      assert(g.index.array.every(i => i < position.count));
      g.dispose();
      residentParts++;
    });
  }
  assert.equal(heads.size, 4);
  paint.dispose();
  releaseResidentMeshCache();
  await Promise.all([prepareTraveller(TRAVELLERS[0].id), prepareTraveller(TRAVELLERS[0].id)]);
  for (const {id} of TRAVELLERS.slice(1)) assert.throws(() => travellerGeometry(id,'head'), /prepareTraveller/);
  console.log('PASS', heads.size, 'independent residents,', residentParts, 'joint meshes, default outfit isolated');
  globalThis.window = new EventTarget();
  globalThis.document = {createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}), fillRect(){}
  })})};
  const origin = new THREE.Vector3();
  const telemetry = { speed:0, boosting:false, strafe:0, yawRate:0, flying:false, climb:0 };
  let frames = 0, sharedActions = 0, maxFootSlip = 0, maxPalmError = 0, contacts = 0, gazeSum = 0, maxGaze = 0;
  for (const reduced of [false,true]) {
    const actor = new PlayerAdventurer(reduced);
    // Use the public articulated face and wing. A floating rig only places
    // its contact after both the traveller and the companion have posed.
    const pet = new ModelCompanion();
    pet.setSpecies(MODEL_COMPANIONS.find(item=>item.id==='moss'),0);
    const companion = pet.group;
    companion.position.set(.85,1.53,-.34);
    actor.group.add(companion);
    const reactions = new PartnerReactions(companion);
    const mask = companion.getObjectByName('familiar-mask');
    const wing = companion.getObjectByName('familiar-right-wing');
    assert(mask?.isMesh && wing?.isMesh);
    reactions.bindRigid({mask,wing});
    const verifySeparate = () => {
      assert.equal(companion.parent, actor.group);
      assert(companion.visible);
      for (const key of ['prepareFusion','setFusion','fusion']) assert(!(key in actor));
      actor.group.traverse(o=>assert(!o.name.startsWith('fusion-'),'unexpected equipment '+o.name));
    };
    verifySeparate();
    for (const {id} of TRAVELLERS) {
      await prepareTraveller(id);
      actor.setTraveller(id);
      verifySeparate();
      const joint = name => actor.group.getObjectByName(name);
      let wave = 0, arc = 0;
      for (let i=0;i<420;i++) {
        if (i===0) actor.greet();
        if (i===104) actor.triggerFire();
        const riding = i>=210 && i<252, flying = i>=252 && i<296;
        const swimming = i>=296 && i<375;
        const speed = i>=144 && i<375 ? 7 : 0;
        actor.updateGround(1/60,origin,.18,{...telemetry,speed,boosting:speed>0,
          yawRate:Math.sin(i/33),flying},flying,false,riding,swimming ? 1.3 : 0);
        if (riding) actor.alignRider(1);
        actor.group.updateMatrixWorld(true);
        if (riding) assert(Math.abs(joint('hips').position.y-1.105)<1e-4);
        if (flying || swimming) verifySeparate();
        if (i===285) assert(joint('hips').rotation.x>.6, 'missing flight posture');
        if (i===352) assert(joint('hips').rotation.x>.55, 'missing swim stroke');
        actor.group.traverse(o=>assert(o.matrixWorld.elements.every(Number.isFinite),id+' '+o.name));
        assert.notEqual(joint('lids').visible, joint('eyes').visible);
        if (i<98) wave=Math.max(wave,Math.abs(joint('upper_arm_l').rotation.z));
        if (i>=104 && i<140) arc=Math.max(arc,Math.abs(joint('upper_arm_r').rotation.x));
        frames++;
      }
      assert(wave>1 && arc>.5, JSON.stringify({id,reduced,wave,arc}));
      // Follow the moving root in world space. During steady support a
      // planted boot should stay on the floor, not slide with the avatar.
      const foot=new THREE.Vector3(), root=new THREE.Vector3();
      for(const speed of [5.4,10.2]){
        let previousZ, supports=0;
        for(let frame=0;frame<180;frame++){
          root.z=frame*speed/60;
          actor.updateGround(1/60,root,0,{...telemetry,speed,boosting:speed>6});
          frames++;
          if(frame<90)continue;
          joint('ankle_l').getWorldPosition(foot);
          if(Math.abs(foot.y-.10)>.00001){previousZ=undefined;continue;}
          if(previousZ!==undefined){
            maxFootSlip = Math.max(maxFootSlip,Math.abs(foot.z-previousZ));
            assert.ok(Math.abs(foot.z-previousZ)<.001,id+' planted foot slid at '+speed);
            supports++;
          }
          previousZ=foot.z;
        }
        assert.ok(supports>6,id+' missing support phase at '+speed);
      }
      const pose=(sample,air=false)=>{
        actor.updateGround(0,origin,0,{...telemetry,...sample},air);
        return {knee:joint('shin_l').rotation.x,arm:joint('upper_arm_l').rotation.x,
          hip:joint('hips').position.y};
      };
      const rise=pose({climb:1},true), fall=pose({climb:-1},true);
      assert.ok(rise.knee>fall.knee+.4 && rise.arm>pose({flying:true},true).arm+.5);
      assert.ok(pose({speed:18,dodgeProgress:.5}).hip<pose({}).hip-.08);
      const heads=[];
      actor.group.traverse(o=>{if(o.name==='head') heads.push(o);});
      assert.equal(heads.length,1);
      for (const [kind,duration] of Object.entries(PARTNER_ACTION_SECONDS)) {
        const follow = companion.position.clone();
        const lift = reactions.lift(kind);
        assert(reactions.begin(kind,actor.group));
        actor.interactWithPartner(kind,companion,lift);
        const n = 2*Math.ceil(duration*30);
        const dt = duration/n;
        const near = joint('hand_r'), far = joint('hand_l');
        const glove = near.children.find(child=>child.isMesh);
        const firstNear=near.getWorldPosition(new THREE.Vector3());
        const firstFar=far.getWorldPosition(new THREE.Vector3());
        let response=0, handMotion=0;
        for (let frame=1;frame<=n;frame++) {
          // Keep the field update order, including the same-frame IK callback.
          actor.updateGround(dt,origin,0,telemetry);
          reactions.restore();
          companion.position.copy(follow);
          companion.rotation.set(0,0,0);
          reactions.place(dt,reduced,false,kind==='flight');
          reactions.finish();
          actor.group.updateMatrixWorld(true);
          verifySeparate();
          response=Math.max(response,Math.abs(reactions.bow),Math.abs(reactions.wag),Math.abs(reactions.raise));
          handMotion=Math.max(handMotion,near.getWorldPosition(point).distanceTo(firstNear),
            far.getWorldPosition(point).distanceTo(firstFar));
          if(frame/n>=.28 && frame/n<=.70 && ['pet','feed','highFive'].includes(kind)) {
            const mark = getPartnerContact(companion);
            assert.equal(mark?.target,kind==='highFive'?wing:mask);
            const {vertex} = companion.userData.partnerContact;
            const goal = mark.target.getVertexPosition(vertex,new THREE.Vector3());
            assert(goal.distanceTo(mark.point)<.001);
            goal.applyMatrix4(mark.target.matrixWorld);
            const normal = mark.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(mark.target.matrixWorld));
            const target = goal.clone();
            // Verify the actual glove vertex against the designed normal
            // clearance, retaining the 1 mm error budget in every pose.
            goal.addScaledVector(normal,kind==='feed' ? .009 : .004);

            let error = Infinity, depth = Infinity;
            for(let i=0; i<glove.geometry.attributes.position.count; i++) {
              glove.getVertexPosition(i,point).applyMatrix4(glove.matrixWorld);
              error=Math.min(error,point.distanceTo(goal));
              depth=Math.min(depth,point.sub(target).dot(normal));
            }
            maxPalmError = Math.max(maxPalmError,error);
            assert(error < .001 && depth > -.001,JSON.stringify({kind,id,reduced,error,depth}));
            const head=joint('head');
            const view=head.getWorldDirection(new THREE.Vector3());
            const aim=target.sub(actor.eyePosition(point));
            const angle=view.angleTo(aim);
            // The torso and neck can reach their angular limits. The face
            // should still point within 15 degrees of the actual contact.
            assert(angle < Math.PI/12,JSON.stringify({kind,id,reduced,angle}));
            maxGaze=Math.max(maxGaze,angle);
            gazeSum+=angle;
            contacts++;
          }
          frames++;
        }
        assert(!reactions.active && response>.02 && handMotion>.065,JSON.stringify({kind,id,reduced,response,handMotion}));
        assert(companion.position.distanceTo(follow)<1e-6);
        sharedActions++;
      }
      assert(reactions.begin('feed',actor.group));
      actor.interactWithPartner('feed',companion);
      reactions.reset();
      actor.cancelPartnerAction();
      actor.updateGround(1/60,origin,.18,telemetry);
      verifySeparate();
    }
    pet.dispose();
    actor.dispose();
    assert(!reactions.active);
  }
  console.log('PASS',TRAVELLERS.length,'travellers,',frames,'frames, normal and reduced motion',
    {sharedActions,maxFootSlip,maxPalmError,contacts,meanGazeDeg:THREE.MathUtils.radToDeg(gazeSum/contacts),
      maxGazeDeg:THREE.MathUtils.radToDeg(maxGaze)});
} finally {
  await server.close();
}

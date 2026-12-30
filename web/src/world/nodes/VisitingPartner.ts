import { Group, MathUtils, Matrix4, Quaternion, SkinnedMesh, Vector3 } from 'three';
import { createRoamingModel, type RoamingModel } from '../render/roamingModel';
import { expandedSpeciesById } from '../rpg/petStats';
import { guideLodgeCompanion, hitsLodge, nearLodge } from '../render/lodgeSites';
import { patchPainterlyAir } from '../render/painterly/globalAir';
import type { GroundTravelController } from '../render/GroundTravelController';
import { PARTNER_ACTION_SECONDS, type PartnerAction } from './partnerActions';
import { setPartnerContact } from './partnerContact';
import { companionSweepClear } from './companionSpace';
import { CompanionStride } from './CompanionRoam';
import { VisitorSceneActor } from './visitorShore';

interface Arrival {
  side:number;
  doorway?: { x:number; z:number; heading:number; offset:number };
}

const { clamp, smoothstep } = MathUtils;
const local = new Matrix4(), inverse = new Matrix4();
const a = new Vector3(), b = new Vector3(), c = new Vector3(), pos = new Vector3(), dir = new Vector3();
const surface = new Float32Array(3072*3);
const swimPitch = .27;
const reachFrom = new Vector3(), reachAxis = new Vector3(), reachTo = new Vector3();
const liftTurn = new Quaternion(), turnBlend = new Quaternion();

/** Offer the nearer forepaw on both rendered levels. The IK pass restores
 * the shoulder before its next sample. Leave the other three pads planted. */
function offerPaw(actor: RoamingModel, name: string, amount: number) {
  const hd = actor.hd;
  if (!hd || amount <= 0) return;
  const socket = 'socket_'+name, proxy = hd.socket(socket);
  if (!proxy) return;
  hd.root.traverseVisible(mesh=>{
    if (!(mesh instanceof SkinnedMesh)) return;
    const paw = mesh.skeleton.bones.find(bone=>bone.name===name);
    const pad = paw?.getObjectByName(socket), leg = paw?.parent?.parent;
    if (!leg?.parent || !pad || pad.userData.hdStance!==true) return;
    // Rotate about the shoulder in the sloped trunk's frame. Preserve the
    // authored bone lengths and the bend of the active startle clip.
    reachFrom.setFromMatrixPosition(pad.matrixWorld).applyMatrix4(inverse.copy(leg.parent.matrixWorld).invert());
    reachFrom.sub(leg.position).normalize();
    reachTo.set(name==='paw_fr' ? -.27 : .27,.24,1).normalize();
    liftTurn.setFromUnitVectors(reachFrom,reachTo);
    leg.quaternion.premultiply(turnBlend.identity().slerp(liftTurn,amount));
    leg.updateMatrixWorld(true);
    pad.userData.hdStance=false;
    if (mesh.castShadow) {
      proxy.matrix.copy(hd.root.matrixWorld).invert().multiply(pad.matrixWorld);
      proxy.matrix.decompose(proxy.position,proxy.quaternion,proxy.scale);
      proxy.updateMatrixWorld(true);
    }
  });
}

function longSwimmer(actor:RoamingModel) {
  return actor.aquatic ? smoothstep(actor.heightM,1.55,2.1) : 0;
}

function silhouette(shape: string, h: number) {
  const swims=shape==='shark' || shape==='fish';
  const wing=shape==='bird' || shape==='bug';
  return {
    radius:h*(shape==='bird' ? 1.18 : .8),
    front:h*(swims ? 1.05 : wing ? .72 : .54),
    back:h*(swims ? 1.53 : .78),
  };
}

/** Clearance in front of a prospective tangent plane. Prefer an exposed patch
 * wide enough for the glove to miss the neighbouring ear, beak or shell. */
function exposed(score: number, best: number, length: number) {
  let depth = 0;
  for (let i=0; i<length; i+=3) {
    const dx = surface[i]-pos.x, dy = surface[i+1]-pos.y, dz = surface[i+2]-pos.z;
    const d2 = dx*dx+dy*dy+dz*dz;
    if (d2 > .12*.12) continue;
    const above = dx*dir.x+dy*dir.y+dz*dir.z;
    const radial = d2-above*above;
    if (above <= 0 || radial > .068*.068) continue;
    depth = Math.max(depth,above*(radial < .026*.026 ? 2.6 : 1));
    if (score-4.8*depth <= best) break;
  }
  return score-4.8*depth;
}

/** Locate a forward-facing patch once per gesture. Track that same triangle
 * through skinning so the hand follows a moving cheek or fin without hopping
 * between neighbouring features when the creature turns. */
class TouchPatch {
  mesh?: SkinnedMesh;
  readonly point = new Vector3();
  readonly normal = new Vector3();
  triangle = 0;
  private tip = -1;

  private read(mesh: SkinnedMesh, i: number, tip: number) {
    const index = mesh.geometry.index;
    mesh.getVertexPosition(index ? index.getX(i) : i,a);
    mesh.getVertexPosition(index ? index.getX(i+1) : i+1,b);
    mesh.getVertexPosition(index ? index.getX(i+2) : i+2,c);
    this.point.copy(a).add(b).add(c).multiplyScalar(1/3);
    // Long tapered faces can be almost a metre deep. Pick a point inside
    // the leading corner and retain its barycentric weights for the stroke.
    if (tip===3) {
      const pitch = Math.tan(swimPitch);
      const az = a.z+pitch*a.y, bz = b.z+pitch*b.y, cz = c.z+pitch*c.y;
      tip = az>=bz && az>=cz ? 0 : bz>=cz ? 1 : 2;
    }
    if (tip>=0) this.point.lerp(tip===0 ? a : tip===1 ? b : c,.91);
    this.normal.crossVectors(b.sub(a),c.sub(a)).normalize();
    return tip;
  }

  sample(group: Group, actor: RoamingModel, action: PartnerAction, maxHeight: number, side: number, paw?: string) {
    group.updateWorldMatrix(true,false);
    group.updateMatrixWorld(true);
    inverse.copy(group.matrixWorld).invert();
    // HD can crossfade in the middle of a gesture. Follow its dominant skin
    // and retain the chosen triangle until that level actually changes.
    if (actor.hd && this.mesh && !this.mesh.castShadow) this.mesh=undefined;
    if (!this.mesh) {
      const pet = action === 'pet', five = action === 'highFive';
      const h = actor.heightM;
      const swimmer = longSwimmer(actor);
      const y = Math.min(pet ? 1.16 : .97, h * (pet ? .78 : .56));
      const x = five ? -side*.32 * Math.min(h,1.3) : 0;
      let best = -Infinity;
      actor.mesh.traverseVisible(mesh => {
        if (!(mesh instanceof SkinnedMesh) || (actor.hd && !mesh.castShadow)) return;
        local.multiplyMatrices(inverse,mesh.matrixWorld);
        const joint = paw ? mesh.skeleton.bones.findIndex(bone=>bone.name===paw) : -1;
        if (joint>=0) {
          const leg=mesh.skeleton.bones[joint].parent!.parent!;
          reachFrom.setFromMatrixPosition(leg.matrixWorld).applyMatrix4(inverse);
        }
        // Ignore a high back, shell or tail behind the head. Use the extent
        // of the posed muzzle, not the rest box (which also encloses wings).
        const vertices = mesh.geometry.attributes.position.count;
        let front = 0, length = 0;
        for (let j=0; j<vertices; j+=Math.ceil(vertices/(surface.length/3))) {
          mesh.getVertexPosition(j,pos).applyMatrix4(local);
          pos.toArray(surface,length);
          length += 3;
          if (Math.abs(pos.x)<.25*h) front = Math.max(front,pos.z);
        }
        const n = mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count;
        const step = swimmer ? 3 : 3 * Math.max(1,Math.ceil(n/(h<.5 ? 7800 : 3600)));
        for (let i=0; i+2<n; i+=step) {
          if (joint>=0 && mesh.geometry.attributes.skinIndex.getX(mesh.geometry.index?.getX(i)??i)!==joint) continue;
          // Field eye patches are each bound to one joint. Keep them in
          // the clearance surface above, but never offer one to a hand.
          if (!actor.hd) {
            const first = mesh.geometry.index?.getX(i) ?? i;
            const joint = mesh.geometry.attributes.skinIndex.getX(first);
            const tag = mesh.skeleton.bones[joint].userData;
            if (tag.fieldRole==='eye' || tag.fieldGaze) continue;
          }
          const tip = this.read(mesh,i,swimmer ? 3 : -1);
          pos.copy(this.point).applyMatrix4(local);
          dir.copy(this.normal).transformDirection(local);
          if (joint>=0) {
            // Pick the outward surface of the offered pad, not an ear or
            // muzzle immediately behind it. Retain this actual triangle.
            const score = reachAxis.subVectors(pos,reachFrom).dot(dir);
            if (score>best) { best=score; this.mesh=mesh; this.triangle=i; this.tip=tip; }
            continue;
          }
          // Stroke between the ears, not the raised outer tips.
          if (pet && Math.abs(pos.x)>.09*h) continue;
          const setback = Math.max(0,front*(pet ? .67 : five ? .39 : .8)-pos.z);
          const facing = pet ? .76*dir.y+.55*dir.z : .88*dir.z+.32*dir.y;
          let score = pos.z + (pet ? .48 : .09)*pos.y - Math.abs(pos.x-x)*(five ? .93 : .66)
            - Math.max(0,pos.y-maxHeight)*1.5
            - Math.abs(pos.y-y)*.54 - 2*setback + .13*h*(facing + Math.min(0,dir.y,dir.z)*2);
          if (swimmer) score += 8*swimmer*(pos.z+Math.tan(swimPitch)*pos.y);
          if (score > best) score = exposed(score,best,length);
          if (score > best) { best = score; this.mesh = mesh; this.triangle = i; this.tip = tip; }
        }
      });
    }
    if (!this.mesh) return;
    this.read(this.mesh,this.triangle,this.tip);
    return pos.copy(this.point).applyMatrix4(local.multiplyMatrices(inverse,this.mesh.matrixWorld));
  }
}

/** Each FieldRig vertex belongs to one bone. Project its patch onto the local
 * ground plane with one dot product per vertex, then query the actual terrain
 * at the lowest point. This also catches a tail or wing at the bottom of a
 * stroke. HD rigs already have their own foot solver. */
class FieldSupport {
  private readonly parts = new Map<number,number[]>();

  constructor(private mesh: SkinnedMesh) {
    const {position,skinIndex} = mesh.geometry.attributes;
    for (let i=0; i<position.count; i++) {
      const joint = skinIndex.getX(i);
      let part = this.parts.get(joint);
      if (!part) this.parts.set(joint,part=[]);
      part.push(i);
    }
  }

  clearance(x: number, z: number, floor: number, ground: (x:number,z:number)=>number) {
    const slopeX = (ground(x+.15,z)-floor)/.15, slopeZ = (ground(x,z+.15)-floor)/.15;
    const {geometry,skeleton,bindMatrix} = this.mesh;
    const v = geometry.attributes.position;
    let min = Infinity;
    for (const [joint,vertices] of this.parts) {
      local.multiplyMatrices(skeleton.bones[joint].matrixWorld,skeleton.boneInverses[joint]).multiply(bindMatrix);
      const m = local.elements;
      const dx = m[1]-slopeX*m[0]-slopeZ*m[2], dy = m[5]-slopeX*m[4]-slopeZ*m[6];
      const dz = m[9]-slopeX*m[8]-slopeZ*m[10], base = m[13]-slopeX*(m[12]-x)-slopeZ*(m[14]-z);
      let support = -1;
      for (let i=0; i<vertices.length; i++) {
        const k = vertices[i];
        const h = base + dx*v.getX(k) + dy*v.getY(k) + dz*v.getZ(k);
        if (h<min) { min = h; support = k; }
      }
      if (support>=0) pos.fromBufferAttribute(v,support).applyMatrix4(local);
    }
    return Number.isFinite(min) ? pos.y-ground(pos.x,pos.z) : NaN;
  }
}

// Footless visitors use blended skin weights. Project each bone onto the
// terrain plane once and blend those scalar heights. Only the lowest vertex
// needs full skinning and a ground query, even on the detailed shell.
const supportPlanes = new WeakMap<SkinnedMesh,Float64Array>();
function shellGap(mesh: SkinnedMesh,x:number,z:number,sx:number,sz:number,ground:(x:number,z:number)=>number) {
  const {bones,boneInverses}=mesh.skeleton;
  let planes=supportPlanes.get(mesh);
  if (!planes) supportPlanes.set(mesh,planes=new Float64Array(4*bones.length));
  for (let k=0;k<bones.length;k++) {
    local.multiplyMatrices(bones[k].matrixWorld,boneInverses[k]).multiply(mesh.bindMatrix);
    const m=local.elements;
    planes[k*4] = m[1]-sx*m[0]-sz*m[2];
    planes[k*4+1] = m[5]-sx*m[4]-sz*m[6];
    planes[k*4+2] = m[9]-sx*m[8]-sz*m[10];
    planes[k*4+3] = m[13]-sx*(m[12]-x)-sz*(m[14]-z);
  }
  const {position:v,skinIndex:j,skinWeight:w}=mesh.geometry.attributes;
  let low=Infinity, index=-1;
  for (let i=0;i<v.count;i++) {
    const px=v.getX(i), py=v.getY(i), pz=v.getZ(i);
    const first=j.getX(i)*4, weight=w.getX(i);
    let h=planes[first]*px+planes[first+1]*py+planes[first+2]*pz+planes[first+3];
    if (weight!==1) {
      h*=weight;
      for (let k=1;k<4;k++) {
        const part=w.getComponent(i,k);
        if (!part) continue;
        const b=j.getComponent(i,k)*4;
        h+=part*(planes[b]*px+planes[b+1]*py+planes[b+2]*pz+planes[b+3]);
      }
    }
    if (h<low) { low=h; index=i; }
  }
  if (index<0) return Infinity;
  mesh.getVertexPosition(index,pos).applyMatrix4(mesh.matrixWorld);
  return pos.y-ground(pos.x,pos.z);
}

/**
 * Use the captured animal's own field rig, colour and LOD for travel and care.
 * Its transform is relative to the same ground frame as the travelling pair.
 */
export class VisitingPartner {
  readonly group = new Group();
  private actor?: RoamingModel;
  private scene?: VisitorSceneActor;
  private id?: string;
  private uid?: string;
  private shiny = false;
  private time = 0;
  private age = 0;
  private feet = new Vector3();
  private readonly trail = new Vector3();
  private readonly stride = new CompanionStride();
  private stepPhase = 0;
  private cadence = 0;
  private tracking = false;
  private bearing = 0;
  private turn = 0;
  private pace = 0;
  private current?: PartnerAction;
  private focus = 0;
  private side = 1;
  private doorway?: Arrival['doorway'];
  private interrupted?: { start: Vector3; yaw: number; focus: number };
  private touch = new TouchPatch();
  private airborne = false;
  private float = 0;
  private descentLimit = 0;
  private support?: FieldSupport;
  private waterY = -Infinity;
  private draft = Infinity;
  private ground = (x:number,z:number) => {
    const bed = this.surface.sampleVisualGround(x,z);
    const depth = this.waterY-bed;
    // Apply the same buoyancy as a travelling companion, using depth at
    // each paw. Tiny animals float with their muzzle above the surface.
    return depth > 0 ? bed + Math.max(.58*depth, depth-this.draft) : bed;
  };

  constructor(private surface: GroundTravelController, private compact: boolean) {
    this.group.name = 'visiting-partner';
    this.group.visible = false;
  }

  get partnerAction() { return this.current; }
  get partnerPhase() { return this.current ? this.age / PARTNER_ACTION_SECONDS[this.current] : null; }
  get present() { return !!this.actor; }
  get sceneActor() { return this.scene; }
  get ready() { return !!this.actor && (this.actor.shown?.() ?? true); }
  get lift() {
    const height = this.actor?.heightM ?? 1;
    return this.airborne ? 1.13 : clamp(height * .78,.14,1.33);
  }

  /** Resolve the open flank before dismissing the regular partner. Reserve
   * enough space for the full silhouette even while the rig is loading. */
  visitSpaceCheck(id: string) { return !!this.arrival(id); }

  private arrival(id:string): Arrival | undefined {
    const owner = this.group.parent, species = expandedSpeciesById(id);
    if (!owner || !species) return {side:1};
    const {x,z} = owner.position, {height:h,shape} = species;
    const swims = shape==='shark' || shape==='fish';
    const wing = shape==='bird' || shape==='bug';
    const hover = swims || wing || shape==='jelly' || shape==='sprout' || shape==='wisp';
    const swimmer = swims ? smoothstep(h,1.55,2.1) : 0;
    const body = {
      ...silhouette(shape,h),
      height:h+(hover ? .85+.42*h*swimmer : .16), hover,
    };
    const site = nearLodge(x,z,12);
    const u = site ? (x-site.x)*site.c-(z-site.z)*site.s : 0;
    const v = site ? (z-site.z)*site.c+(x-site.x)*site.s : 0;
    const angle = owner.rotation.y-(site?.yaw ?? 0), cs = Math.cos(angle), sn = Math.sin(angle);
    if (site && Math.abs(u)<site.porch+.2 && v>site.d-1.6 && v<site.foot+.1) {
      if (body.height>site.lintel-.2 || body.radius+.15>site.door || body.front+body.back>site.d) return;
    } else if (site && Math.abs(u)<site.half+.35 && Math.abs(v)<site.d+.35) {
      if (body.height>site.top-site.floor-.24 || body.front+body.back>site.depth-2.4) return;
    }
    const gate = site && Math.abs(u)<site.door+.05 && Math.abs(v-site.d)<1.55 && Math.abs(cs)>.9;
    const sign = Math.sign(cs);
    const preferred = gate && Math.abs(u)>.12 ? -Math.sign(u)*sign : 1;
    for (const side of [preferred,-preferred]) {
      const plan: Arrival = {side};
      const from = new Vector3(side*Math.max(.96,h*(.58+.44*swimmer)+.47),0,.27+.36*h*swimmer);
      let start = -side*(1.14+.70*swimmer), end = -side*(1.8+.12*swimmer);
      if (gate) {
        // Come down the stair axis. Keep this frame stable until release,
        // including when a second gesture interrupts the return step.
        const distance = clamp(h+.74,1,1.85);
        plan.doorway = {
          x:side*Math.max(.055,side*(-u*cs-sn*sign*distance)),
          z:-u*sn+Math.abs(cs)*distance,
          heading:Math.atan2(-sn*sign,Math.abs(cs)),
          offset:side*sign*(u+cs*side*.40+sn*.385),
        };
        from.set(plan.doorway.x,0,plan.doorway.z);
        start = end = Math.PI+plan.doorway.heading-side*clamp(plan.doorway.offset*1.2,-.66,.45);
      } else {
        guideLodgeCompanion(owner,from);
      }
      const tx = side*(gate ? .4 : .46)-Math.sin(end)*body.front;
      const tz = (gate ? .385 : .36)-Math.cos(end)*body.front;
      if (site) {
        this.feet.set(tx,0,tz);
        owner.localToWorld(this.feet);
        if (hitsLodge(this.feet.x,this.feet.z,body.radius)) continue;
      }
      if (companionSweepClear(this.surface,owner,from.x,from.z,start,tx,tz,end,body)) return plan;
    }
  }

  select(id?: string, shiny = false, uid?: string) {
    if (id === this.id && shiny === this.shiny && uid === this.uid) return;
    this.dispose();
    if (!id) return;
    const model = createRoamingModel(id, this.compact, this.ground, shiny);
    this.actor = model;
    const shape = expandedSpeciesById(id)!.shape;
    this.airborne = model.aquatic || shape === 'bird' || shape === 'bug' ||
      (!model.shown && (shape === 'sprout' || shape === 'wisp' || shape === 'jelly'));
    this.scene = new VisitorSceneActor(this.group,model,{
      ...silhouette(shape,model.heightM),height:model.heightM,hover:this.airborne,
    });
    this.float = model.aquatic ? .73 : shape === 'jelly' ? .32 : 0;
    this.descentLimit = shape === 'jelly' ? .30 : shape === 'bird' || shape === 'bug' ? -1.1 : -.24;
    this.support = model.mesh instanceof SkinnedMesh ? new FieldSupport(model.mesh) : undefined;
    this.id = id;
    this.uid = uid;
    this.shiny = shiny;
    this.time = 0;
    const plan = this.arrival(id);
    this.side = plan?.side ?? 1;
    this.doorway = plan?.doorway;
    this.group.add(model.mesh);
    this.group.visible = true;
    patchPainterlyAir(this.group, true);
    this.update(0, true);
  }

  play(action: PartnerAction) {
    // Another care input can arrive before the return step has finished.
    // Ease out of that pose rather than teleporting back to the waiting spot.
    this.interrupted = this.current || this.turn > .001 ? {
      start:this.group.position.clone(), yaw:this.group.rotation.y, focus:this.focus,
    } : undefined;
    setPartnerContact(this.group);
    this.touch.mesh = undefined;
    this.age = 0;
    this.current = action;
  }

  // Turns move the slot on an arc even if the traveller's centre stands
  // still. Use that world displacement, then account for the little steps
  // needed to face the traveller again when the walk ends.
  private follow(dt: number, free: boolean, height: number, four: boolean) {
    const { feet, group, trail } = this;
    const dx = feet.x-trail.x, dz = feet.z-trail.z;
    const distance = Math.hypot(dx,dz);
    if (!dt && this.tracking && free && distance<1e-6) {
      group.rotation.y = this.bearing;
      return this.pace;
    }
    const continuous = this.tracking && free && dt>0 && distance < 22*dt;
    trail.copy(feet);
    this.tracking = free;
    const home = group.rotation.y;
    if (!continuous) {
      this.bearing = home;
      this.pace = 0;
      this.turn = 0;
      return 0;
    }
    const speed = distance/dt;
    const m = group.parent?.matrixWorld.elements;
    const yaw = m ? Math.atan2(m[8],m[10]) : 0;
    const pivot = speed <= .04;
    const wanted = pivot ? home : Math.atan2(dx,dz)-yaw;
    const delta = wanted-this.bearing;
    const change = clamp(Math.atan2(Math.sin(delta),Math.cos(delta)),-dt*5.6,dt*5.6);
    this.bearing += change;
    this.turn = Math.abs(Math.atan2(Math.sin(this.bearing-home),Math.cos(this.bearing-home)));
    group.rotation.y = this.bearing;
    // During a pivot a quadruped must move both diagonals in turn. One
    // walk stride per radian keeps a planted forepaw from towing the trunk
    // down over the opposite hind leg. Match the world scale used by HdMotion.
    const turnRadius = height * (four && pivot ? .42 * (m?.[5] ?? 1) : .21);
    this.pace = Math.max(speed, Math.abs(change)*turnRadius/dt);
    return this.pace;
  }

  private alignSlope(x:number,z:number) {
    const yaw=(this.group.parent?.rotation.y ?? 0)+this.group.rotation.y;
    const c=Math.cos(yaw),s=Math.sin(yaw);
    const gx=(this.ground(x+.15,z)-this.ground(x-.15,z))/.30;
    const gz=(this.ground(x,z+.15)-this.ground(x,z-.15))/.30;
    if (Math.hypot(gx,gz)<.88) {
      this.group.rotation.x=-Math.atan(s*gx+c*gz);
      this.group.rotation.z=Math.atan((c*gx-s*gz)*Math.cos(this.group.rotation.x));
    }
  }

  update(dt: number, reduced: boolean) {
    const actor = this.actor;
    if (!actor) return;
    const immersion = this.surface.immersion;
    if (immersion > 0) {
      const parent = this.group.parent;
      const level = this.surface.getPlayerPosition?.(this.feet).y ?? parent?.getWorldPosition(this.feet).y;
      this.waterY = level === undefined ? -Infinity : level + immersion;
      this.draft = this.airborne ? Infinity : .32*actor.heightM*(parent?.matrixWorld.elements[5] ?? 1);
    } else this.waterY = -Infinity;
    // The authored field animations are time based. Let wings, tails and
    // fins beat faster when the animal moves, independently of player input.
    this.time += dt*(1+(this.support && !reduced ? this.cadence*.55 : 0));
    const cue = this.current;
    if (cue) this.age += dt;
    const phase = cue ? Math.min(1,this.age / PARTNER_ACTION_SECONDS[cue]) : 0;
    const beat = Math.sin(Math.PI * phase);
    const energy = reduced ? 0 : beat * beat;
    const reach = cue === 'pet' || cue === 'feed' || cue === 'highFive';
    const approach = reach ? smoothstep(phase,0,.26) * (1-smoothstep(phase,.72,1)) : 0;
    // Sniffing lowers the nose. In shallow water let the swimmer tread a
    // little higher so the fruit and the hand stay above the waterline.
    if (actor.hd && immersion>0 && cue==='feed') this.draft *= 1-.16*approach;
    const step = cue === 'assist' ? .65 * energy : cue === 'guard' ? .34 * energy : 0;
    const jump = cue === 'cheer' ? .2 : cue === 'flight' ? .48 : 0;
    const swimmer = longSwimmer(actor);
    const radius = Math.max(.96,actor.shadow*actor.mesh.scale.x+.57,actor.heightM*(.58+.44*swimmer)+.47);
    const p = this.group.position;
    const oldX=p.x,oldZ=p.z;
    const previous = this.interrupted;
    const blend = previous ? 1-smoothstep(phase,0,.26) : 0;
    const focus = reach ? approach : cue ? beat : 0;
    this.focus = previous ? focus+(previous.focus-focus)*blend : focus;
    const alert = .32 + .68*this.focus;
    const gesture=this.scene?.step(this.time,alert,dt,reduced,cue,phase,this.side);
    const biped = !!actor.hd?.socket('socket_sole_l');
    const four = !!actor.hd?.socket('socket_paw_fl');
    const shell = !!actor.hd && !four && !biped && !this.airborne && this.ready;
    const offered = four && cue==='highFive' ? this.side>0 ? 'paw_fr' : 'paw_fl' : undefined;
    if (reach) actor.pose(this.time,alert,dt,undefined,0,false,gesture);
    if (offered) offerPaw(actor,offered,approach);
    const contact = reach && phase < 1 && this.ready &&
      this.touch.sample(this.group,actor,cue,1.28+swimmer*actor.heightM*.36-(this.airborne ? this.descentLimit : 0),this.side,offered);
    const door = this.doorway;
    const paw = cue==='highFive' && contact ? this.side*contact.x*approach : 0;
    // Long swimmers begin with the nose angled toward the hand. Swinging
    // the whole body from a broadside pose would sweep across the traveller.
    const yaw = door ? Math.PI+door.heading-this.side*clamp((door.offset+paw)*1.2,-.66,.45)
      : -this.side*(1.14+.70*swimmer+(reach ? (.66-.58*swimmer)*approach : .26*focus));
    this.group.rotation.set(swimPitch*swimmer*this.focus,yaw,0,'YXZ');
    if (previous) this.group.rotation.y += (previous.yaw-this.group.rotation.y)*blend;
    p.set(this.side*radius,0,.27+step+.36*actor.heightM*swimmer);
    if (door) p.set(door.x,0,door.z);
    else if (this.group.parent) guideLodgeCompanion(this.group.parent,p);
    let hover = this.float + (actor.aquatic && !reduced ? .065 * Math.sin(this.time * 3.6) : 0);
    // Keep the body on the same slope throughout touching, feeding and
    // waving. Rotate the skin before solving the hand's horizontal reach.
    if ((this.support || biped || shell) && !this.airborne && !door && gesture) {
      this.feet.copy(p);
      this.group.parent?.localToWorld(this.feet);
      this.alignSlope(this.feet.x,this.feet.z);
    }
    if (contact) {
      contact.applyQuaternion(this.group.quaternion);
      const low = this.airborne ? 0 : 1-smoothstep(contact.y,.36,.8);
      // Leave space for the crouching traveller's forward knee and boot.
      p.x += (this.side*(door ? .40 : .46-.06*low)-contact.x-p.x) * approach;
      p.z += ((door ? .385 : .36-.05*low)-contact.z-p.z) * approach;
    }
    if (previous) {
      p.x += (previous.start.x-p.x)*blend;
      p.z += (previous.start.z-p.z)*blend;
    }
    const following = !gesture && !door;
    if (following && this.scene) {
      // Preserve a stationary pause in the middle of a delayed step. A hand
      // cue or a doorway owns the exact local slot and never inherits lag.
      if (!dt && this.tracking) { p.x=oldX; p.z=oldZ; }
      else this.stride.follow(this.group,this.scene.body,this.surface,dt,reduced);
    } else this.stride.reset();
    this.feet.copy(p);
    this.group.parent?.localToWorld(this.feet);
    const speed = this.follow(dt,following,actor.heightM,four);
    if (this.support && !reach) {
      const travel=following ? smoothstep(speed,.025,Math.max(.32,actor.heightM*1.4)) : 0;
      this.cadence+=(travel-this.cadence)*(1-Math.exp(-dt*13));
      actor.pose(this.time,alert+this.cadence*.23,dt,undefined,speed,false,gesture,following);
    }
    const floor = this.ground(this.feet.x, this.feet.z);
    // The HD four-legged solver banks the trunk itself. The two-legged
    // visitor has a low, broad body extending well beyond its narrow soles.
    if ((biped || shell) && !door && !this.airborne) this.alignSlope(this.feet.x,this.feet.z);
    const scale = this.group.parent?.matrixWorld.elements[5] ?? 1;
    if (Number.isFinite(floor) && scale > .001) p.y = (floor - this.feet.y) / scale;
    if (contact && this.airborne) {
      const target = clamp(1.14-contact.y-p.y, this.descentLimit-1.36*swimmer, 1.04);
      hover += (target-hover) * approach;
    }
    p.y += hover;
    if (previous) {
      p.y += (previous.start.y-p.y)*blend;
      if (!blend) this.interrupted = undefined;
    }
    if (this.support && scale > .001 && Number.isFinite(floor)) {
      if (following && !this.airborne) {
        // Many field creatures have a shared paw/root joint. Transfer weight
        // across their real footprint before solving the lowest skin point.
        this.alignSlope(this.feet.x,this.feet.z);
        const amplitude=reduced ? 0 : this.cadence;
        this.stepPhase=(this.stepPhase+dt*Math.min(17,speed*5/Math.max(.25,actor.heightM)))%(2*Math.PI);
        this.group.rotation.z+=.054*amplitude*Math.sin(this.stepPhase);
        this.group.rotation.x+=.028*amplitude*Math.cos(2*this.stepPhase);
      }
      this.group.updateMatrixWorld(true);
      const gap = this.support.clearance(this.feet.x,this.feet.z,floor,this.ground);
      if (Number.isFinite(gap)) p.y += this.airborne ? Math.max(0,.055-gap/scale) : door ? clamp(-gap/scale,-.09,.15) : -gap/scale;
    }
    p.y += jump * energy;
    if (!reach && !this.support) actor.pose(this.time,alert,dt,undefined,speed || step*3,
      cue === 'guard' && phase < .3 && !reduced,gesture,following);
    if (shell && scale>.001 && Number.isFinite(floor)) {
      this.group.updateMatrixWorld(true);
      const {x,z}=this.feet;
      const sx=(this.ground(x+.15,z)-floor)/.15, sz=(this.ground(x,z+.15)-floor)/.15;
      let gap=Infinity;
      actor.mesh.traverseVisible(mesh=>{
        if (mesh instanceof SkinnedMesh) gap=Math.min(gap,shellGap(mesh,x,z,sx,sz,this.ground));
      });
      if (Number.isFinite(gap)) p.y+=jump*energy-gap/scale;
    }
    if (reach && !this.airborne && (biped || four)) {
      // The reach above was sampled before translating and turning toward
      // the hand. Replant at the resolved transform, on the same clip tick.
      actor.pose(this.time,alert,0,undefined,0,false,gesture);
      if (offered) offerPaw(actor,offered,approach);
      if (contact) this.touch.sample(this.group,actor,cue,1.28,this.side,offered);
    }
    if (contact) {
      this.group.updateMatrixWorld(true);
      setPartnerContact(this.group,this.touch.mesh,this.touch.point,this.touch.normal,this.touch);
    } else if (this.touch.mesh) {
      setPartnerContact(this.group);
      this.touch.mesh = undefined;
    }
    if (phase === 1) this.current = undefined;
  }

  dispose() {
    setPartnerContact(this.group);
    this.touch.mesh = undefined;
    this.scene = undefined;
    this.actor?.mesh.removeFromParent();
    this.actor?.dispose();
    this.actor = undefined;
    this.support = undefined;
    this.stride.reset();
    this.stepPhase=this.cadence=0;
    this.tracking = false;
    this.pace = this.turn = 0;
    this.doorway = undefined;
    this.id = undefined;
    this.uid = undefined;
    this.shiny = false;
    this.current = undefined;
    this.interrupted = undefined;
    this.group.visible = false;
  }
}

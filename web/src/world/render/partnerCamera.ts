import { Box3, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { getHdModel } from '../nodes/assetRegistry';
import type { ShoreActor, ShoreFrame } from '../nodes/shorePartner';

const { smoothstep, clamp } = MathUtils;
const WORLD_UP = new Vector3(0,1,0);
type Visibility = (eye: Vector3, subject: Vector3, clearance: number) => boolean;

/** An additive shot while the gesture tray owns the controls. The travel
 * controller retains its original pose, FOV, orientation and lens springs. */
export class PartnerCamera {
  private readonly saved = new Vector3();
  private readonly orientation = new Quaternion();
  private readonly entryEye = new Vector3();
  private readonly entryRotation = new Quaternion();
  private fromMenu = false;
  private readonly focus = new Vector3();
  private readonly subject = new Vector3();
  private readonly direction = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly aim = new Vector3();
  private readonly normal = new Vector3();
  private readonly eye = new Vector3();
  private readonly desired = new Vector3();
  private readonly hit = new Vector3();
  private readonly v = new Vector3();
  private readonly previous = new Vector3();
  private readonly effort = new Vector3();
  private readonly profile = new Vector3();
  private readonly orbitFocus = new Vector3();
  private initialized = false;
  private crown = 0;
  private floor = .67;
  private ceiling = .89;
  private correction = 0;
  private lift = 0;
  private limited = false;
  private applied = false;
  private turn = 0;
  private offset = 0;
  private distance = 0;
  private horizontal = 0;
  private vertical = 0;

  constructor(private readonly camera: PerspectiveCamera, private readonly clear: Visibility) {}

  // A click sees the composed menu view. The next frame supplies the
  // underlying travel camera, which remains the sole restoration target.
  captureEntry() {
    this.entryEye.copy(this.camera.position);
    this.entryRotation.copy(this.camera.quaternion);
    this.fromMenu=true;
  }

  restore() {
    if (!this.applied) return;
    this.camera.position.copy(this.saved);
    this.camera.quaternion.copy(this.orientation);
    this.camera.updateMatrixWorld();
    this.applied = false;
  }

  reset() {
    this.restore();
    this.fromMenu=false;
    this.initialized = false;
    this.limited = false;
    this.correction = 0;
    this.lift = 0;
    this.profile.setScalar(0);
  }

  // A raised landing needs a broadside view of the whole flight, with
  // the traveller on the edge of the composition. Check the path as well
  // as the final eye: a spar can divide two otherwise clear shoulders.
  private frameLanding(frame: ShoreFrame, side: number) {
    const back = this.profile.subVectors(this.subject,frame.target).setY(0).normalize();
    if (back.lengthSq()<.9) return;
    this.right.crossVectors(WORLD_UP,back);
    for(const sign of [side,-side]) {
      this.effort.copy(this.normal).addScaledVector(this.right,sign*1.45).addScaledVector(back,.8);
      this.effort.y+=.92;
      if(!this.clear(this.effort,this.normal,.14))continue;
      this.effort.copy(this.normal).addScaledVector(this.right,sign*5.6).addScaledVector(back,-3.1);
      this.effort.y+=3.24;
      if(!this.clear(this.effort,this.normal,.14) || !this.clear(this.effort,frame.target,.12))continue;
      // Beside the animal, look back from beyond the last post rather
      // than lining its head up with the post on the near rail.
      back.multiplyScalar(sign===side ? -.66 : -.24).addScaledVector(this.right,sign).normalize();
      return;
    }
    back.setScalar(0);
  }

  // A chord across a quarter turn passes directly over the traveller.
  // Interpolate azimuth, elevation and sight distance about the moving
  // subject instead. Endpoints match the saved travel pose and lens.
  private orbit(shot: Vector3, mix: number, entering=false) {
    const start=entering?this.entryEye:this.saved;
    const initial = this.v.set(0,0,1).applyQuaternion(entering?this.entryRotation:this.orientation);
    const final = this.effort.subVectors(this.eye,this.focus);
    const range = start.distanceTo(this.normal), reach = final.length();
    const target = this.orbitFocus.copy(start).addScaledVector(initial,-range).lerp(this.focus,mix);
    const turn = Math.atan2(final.x*initial.z-final.z*initial.x,initial.x*final.x+initial.z*final.z);
    const angle = Math.atan2(initial.x,initial.z)+turn*mix;
    const rise = MathUtils.lerp(Math.asin(clamp(initial.y,-1,1)),Math.atan2(final.y,Math.hypot(final.x,final.z)),mix)
      + 1.16*mix*(1-mix);
    // Bring a long travel boom in before the fastest part of the turn.
    const length = MathUtils.lerp(range,reach,mix+smoothstep(range-reach,0,4)*.84*mix*(1-mix));
    const radius = Math.cos(rise)*length;
    shot.set(radius*Math.sin(angle),length*Math.sin(rise),radius*Math.cos(angle)).add(target);
  }

  // The hero's crest may extend far above their eyes. Sample once per
  // gesture. HD packs already supply the full height, so no skin readback.
  private measure(actor: ShoreActor, player: Vector3) {
    const avatar = actor.group.parent?.children.find(node=>node.name==='adventurer_asset' && node.visible);
    if (!avatar) return 2.5;
    const id = avatar.userData.appearance;
    const packed = typeof id === 'string' ? getHdModel(id) : undefined;
    if (packed) return packed.heightM;
    const top = new Box3().setFromObject(avatar).max.y - player.y;
    return top > 0 ? top : 2.5;
  }

  // Take the HUD measurement once. Its client rect includes safe-area
  // padding, rounded corners and the extra row on very narrow phones.
  private inset() {
    const height = (typeof window === 'undefined' ? 0 : window.innerHeight) || 900;
    const tray = typeof document === 'undefined' ? undefined
      : document.querySelector?.('dialog.partner-gestures[open] .partner-gestures__tray');
    const bottom = tray ? height - tray.getBoundingClientRect().top : 58;
    this.floor = clamp(1 - 2*(bottom+5)/height,.38,.67);
    this.ceiling = clamp(1 - 94/height,.65,.89);
  }

  private include(position: Vector3, height: number, radius: number) {
    const v = this.v.copy(position).sub(this.aim);
    v.y += height;
    const z = this.direction.dot(v);
    const h = (Math.abs(this.right.dot(v))+radius) / this.horizontal;
    const y = this.up.dot(v);
    const w = (Math.abs(y)+radius) / (this.vertical*(y<0 ? this.floor : this.ceiling));
    this.distance = Math.max(this.distance, z + Math.max(h,w));
  }

  update(player: Vector3, actor: ShoreActor, frame: ShoreFrame | undefined, center: Vector3,
         elapsed: number, duration: number, dt: number) {
    let mix = smoothstep(elapsed,0,frame ? 1.15 : .81) * (1-smoothstep(elapsed,duration-(frame?1.1:.64),duration));
    if (mix <= 0) return;
    const camera = this.camera;
    this.saved.copy(camera.position);
    this.orientation.copy(camera.quaternion);
    this.applied = true;
    this.normal.copy(player).y += .91;
    const { body } = actor;
    this.subject.copy(center);
    const action = frame?.action;
    const narrow = 1-smoothstep(camera.aspect,.6,1.1);
    const wideSpray = action === 'spray' && body.radius > .8;
    const opening = frame ? smoothstep(elapsed,.36,action==='spray' ? 1.62 : 2.42) *
      (1-smoothstep(elapsed,duration-(action==='spray'?1.64:2.21),duration-.42)) : 0;

    // A large folded wing sits between the lens and the stream. Raise
    // the eye on the free shoulder until impact, retaining the original
    // shoulder for small hovering companions and the run-up to a dive.
    this.direction.subVectors(this.saved,this.normal).setY(0);
    if (this.direction.lengthSq()<.001) this.direction.set(0,0,1);
    this.direction.normalize();
    if (!this.initialized) {
      this.right.crossVectors(WORLD_UP,this.direction);
      const side = this.right.dot(this.v.subVectors(center,player)) < 0 ? -1 : 1;
      const reach = this.direction.dot(this.v);
      this.crown = this.measure(actor,player);
      this.inset();
      this.fromMenu &&= this.entryEye.distanceToSquared(this.saved)>.0001 ||
        this.entryRotation.angleTo(this.orientation)>.002;
      this.previous.copy(this.fromMenu ? this.entryEye : this.saved);
      if (wideSpray) this.turn = -side * .46;
      else if (frame) this.turn = side * (.32+.16*smoothstep(body.radius,.5,1.1));
      else this.turn = side * (reach > .1 ? -.29 : .31);
      this.offset = frame ? side * body.radius*(action==='plunge' ? .46 : .34)*narrow : 0;
      if (frame && narrow) {
        const narrowTurn = wideSpray ? -.36 : action==='plunge' ? -.075 : .24;
        this.turn = MathUtils.lerp(this.turn,side*narrowTurn,narrow);
      }
      if (frame && !narrow && player.y-frame.waterY>.5 && body.radius<.8)
        this.frameLanding(frame,side);
    }
    const broadside = this.profile.lengthSq()>.5;
    if (broadside) {
      const far = smoothstep(this.saved.distanceTo(this.normal),7,11);
      mix = smoothstep(elapsed,0,1.55+.32*far)*(1-smoothstep(elapsed,duration-1.42-.45*far,duration));
    }
    // Finish the handoff before impact or the recall's closing movement.
    const entering=this.fromMenu && elapsed<(frame ? 1.9 : 1.5);
    if(entering)mix=smoothstep(elapsed,0,frame ? 1.65 : 1.5);
    // A narrow lens cannot cover a broadside leap. Look along the
    // route instead, without altering FOV or the travel-camera lens.
    this.direction.applyAxisAngle(WORLD_UP, this.turn*(1+1.1*opening));
    this.direction.y = .22 + opening*(wideSpray ? .56 : .23);
    if(broadside) {
      this.direction.copy(this.profile);
      this.direction.y=.58;
    }
    this.direction.normalize();
    this.right.crossVectors(WORLD_UP,this.direction).normalize();
    this.up.crossVectors(this.direction,this.right);
    this.aim.lerpVectors(this.normal,this.subject,action==='plunge' ? .49 : .58);
    if (frame) this.aim.lerp(frame.target, opening * (action==='spray' ? .36-.22*narrow : .12));
    if (frame && broadside) {
      this.aim.lerpVectors(this.normal,this.subject,action==='spray' ? .66 : .56);
      this.aim.y+=.21;
      this.aim.lerp(frame.target,action==='spray' ? .32 : .14);
    }
    // Move the composition a little up-screen to leave the feet clear of
    // the gesture tray. Use the real aspect and FOV even on a narrow phone.
    this.aim.y -= .11 + (wideSpray ? opening*.65*Math.max(0,.60-this.floor) : 0);
    if (this.offset) this.aim.addScaledVector(this.right,this.offset);
    this.vertical = Math.tan(camera.fov*Math.PI/360)/camera.zoom;
    this.horizontal = this.vertical*camera.aspect*.83;
    this.distance = 3.12;
    this.include(player, .13, .29);
    this.include(player, this.crown, .20);
    if (narrow) this.include(player,this.crown*.72,.26+.42*narrow);
    this.include(this.subject, .49*body.height, .13);
    this.include(this.subject, -.46*body.height, .10);
    this.include(this.subject, 0, Math.max(.22,body.radius*1.1));
    if (frame) {
      this.include(this.subject, -.24*body.height, .92*body.radius);
      this.include(this.subject, .24*body.height, .84*body.radius);
      // The profile of a turning companion includes the tail and the
      // projected wings. Neither is covered by a head/feet capsule.
      const forward = actor.group.getWorldDirection(this.hit).setY(0).normalize();
      const span = Math.abs(this.right.dot(forward));
      const wing = Math.sqrt(Math.max(0,1-span*span)) * body.radius;
      const lateral = Math.max(body.radius*1.1, wing+span*Math.max(body.front,body.back));
      const offset = this.v.subVectors(this.subject,this.aim);
      this.distance = Math.max(this.distance, this.direction.dot(offset) +
        (Math.abs(this.right.dot(offset))+lateral) / this.horizontal);
      if (action==='plunge') {
        this.hit.multiplyScalar(-body.back*.94).add(this.subject);
        this.include(this.hit,-.24*body.height,body.radius*.25);
      }
    }
    if (frame && opening > 0) {
      this.include(this.hit.lerpVectors(this.subject,frame.target,opening),.08,.17);
    }
    if (broadside && frame) {
      this.include(frame.target,.05,.39);
      this.distance=Math.max(this.distance,5.25);
    }
    this.desired.copy(this.aim).addScaledVector(this.direction,clamp(this.distance+.25,3.3,11.8+(frame ? 2.5*narrow : 0)));
    // Keep the travel camera's clearance over steep banks. A high
    // overhead travel view must not pull the whole shot up with it.
    this.desired.y = Math.max(this.desired.y,Math.min(this.saved.y+.17,player.y+3.7));
    if (!this.initialized) {
      this.eye.copy(this.desired);
      this.focus.copy(this.aim);
      this.initialized = true;
    }
    const catchUp = 1 - Math.exp(-Math.max(0,dt)*9);
    this.eye.lerp(this.desired,catchUp);
    this.focus.lerp(this.aim,catchUp);
    const shot = this.desired.lerpVectors(this.saved,this.eye,mix);
    if (broadside || entering) this.orbit(shot,mix,entering);
    this.lift *= Math.exp(-Math.max(0,dt)*2);
    shot.y += this.lift*mix;
    // Move only along the connected visible part of the arc. Searching
    // the whole segment from the travel camera can switch between two
    // isolated gaps in one frame. After contact, approach the next view
    // at a bounded speed, including when the obstruction goes away.
    if (this.limited) {
      const distance = this.previous.distanceTo(shot);
      if (distance > dt*12) shot.lerpVectors(this.previous,shot,dt*12/distance);
      else this.limited = false;
    }
    // A sloping bank can cut across the return arc. Inspect a higher
    // point before stopping at a wall. Lift gradually and let the added
    // clearance ease away as the camera comes back to the travel pose.
    let clear = this.clear(shot,this.normal,.14);
    if (!clear && this.lift < .84) {
      this.effort.copy(shot).y += .42;
      if (this.clear(this.effort,this.normal,.14)) {
        const rise = Math.min(.42,4*dt);
        this.lift += rise;
        shot.y += rise*mix;
        clear = this.clear(shot,this.normal,.14);
      }
    }
    if (!clear) {
      if (!this.limited) {
        let lo=0, hi=1;
        for (let i=0; i<5; i++) {
          const t=(lo+hi)*.5;
          this.effort.lerpVectors(this.previous,shot,t);
          if (this.clear(this.effort,this.normal,.14)) lo=t;
          else hi=t;
        }
        shot.lerpVectors(this.previous,shot,lo);
      } else shot.copy(this.previous);
      this.limited = true;
    }
    this.previous.copy(shot);
    camera.position.copy(shot);
    this.correction += ((this.limited ? .16 : 0)-this.correction)*catchUp;
    camera.lookAt(this.effort.lerpVectors(broadside || entering ? this.orbitFocus : this.focus,this.normal,this.correction));
    if(!broadside && !entering)camera.quaternion.slerp(this.orientation,1-mix);
    camera.updateMatrixWorld();
  }
}

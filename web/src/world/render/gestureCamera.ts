import { Box3, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { getHdModel } from '../nodes/assetRegistry';
import { getPartnerContact } from '../nodes/partnerContact';
import type { PlayerAdventurer } from '../nodes/PlayerAdventurer';
import type { PartnerAction } from '../nodes/partnerActions';
import type { ShoreActor } from '../nodes/shorePartner';

type Clear = (eye: Vector3, subject: Vector3, radius: number) => boolean;
const { clamp, smoothstep, lerp } = MathUtils;
const UP = new Vector3(0,1,0);

/** A temporary view layered on the travel pose. Each frame starts by
 * restoring the exact pose last produced by the ground controller. */
export class GestureCamera {
  private readonly saved = new Vector3();
  private readonly orientation = new Quaternion();
  private readonly player = new Vector3();
  private readonly eyes = new Vector3();
  private readonly crest = new Vector3();
  private readonly centre = new Vector3();
  private readonly contact = new Vector3();
  private readonly chest = new Vector3();
  private readonly sight = new Vector3();
  private readonly aim = new Vector3();
  private readonly forward = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly v = new Vector3();
  private readonly desired = new Vector3();
  private readonly focus = new Vector3();
  private readonly eye = new Vector3();
  private readonly candidate = new Vector3();
  private actor?: ShoreActor;
  private readonly rotation = new Quaternion();
  private applied = false;
  private clock = 0;
  private side = 1;
  private arc = 0;
  private duration = 0;
  private length = 0;
  private radius = 0;
  private lift = 0;
  private height = 0;
  private headroom = 0;
  private angle = 0;
  private top = 0;
  private bottom = 0;
  private limit = 1;
  private distance = 0;
  private lens = 0;

  constructor(private readonly camera: PerspectiveCamera, private readonly clear: Clear) {}

  restore() {
    if (!this.applied) return;
    this.camera.position.copy(this.saved);
    this.camera.quaternion.copy(this.orientation);
    this.camera.updateMatrixWorld();
    this.applied = false;
  }

  reset() {
    this.restore();
    this.actor = undefined;
    this.clock = 0;
    this.limit = 1;
  }

  private begin(hero: PlayerAdventurer, actor: ShoreActor) {
    this.clock = this.lift = 0;
    this.actor = actor;
    this.limit = 1;
    const avatar = hero.group.children.find(node=>node.name==='adventurer_asset' && node.visible);
    const root = hero.hd?.root;
    const id = root?.userData.hdEntity;
    const packed = typeof id==='string' ? getHdModel(id) : undefined;
    const crown = packed && root ? packed.heightM*this.v.setFromMatrixColumn(root.matrixWorld,1).length() :
      avatar ? new Box3().setFromObject(avatar).max.y-this.player.y : 0;
    const eyeHeight = this.eyes.y-this.player.y;
    this.height = Math.max(eyeHeight*1.08,crown);
    this.headroom = clamp(this.height-eyeHeight,.08*this.height,.32*this.height);

    this.side = this.right.dot(this.v.subVectors(this.centre,this.player)) < 0 ? -1 : 1;
    this.angle = hero.hd ? .82 : .52;
    const h = (typeof window!=='undefined' && window.innerHeight) || 900;
    const tray = typeof document==='undefined' ? undefined :
      document.querySelector?.('dialog.partner-gestures[open] .partner-gestures__tray');
    const covered = tray ? h-tray.getBoundingClientRect().top : 58;
    this.top = clamp(1-84/h,.63,.88);
    this.bottom = clamp(1-2*(covered+5)/h,.38,.69);
  }

  private include(point: Vector3, lift: number, width: number, margin: number) {
    const v = this.v.subVectors(point,this.aim);
    v.y += lift;
    const depth = this.forward.dot(v), y = this.up.dot(v);
    const widthNeed = (Math.abs(this.right.dot(v))+width)/(this.camera.aspect*.87);
    const heightNeed = (Math.abs(y)+margin)/(y<0 ? this.bottom : this.top);
    this.distance = Math.max(this.distance,depth+Math.max(widthNeed,heightNeed)/this.lens);
  }

  private open(point: Vector3) {
    return this.clear(point,this.chest,.14) && this.clear(point,this.sight,.12);
  }


  /** Orbit around the pair. A chord between opposing views goes through
   * the traveller. The initial orientation rotates with the same arc. */
  private orbit(t: number) {
    const p=this.candidate;
    p.subVectors(this.saved,this.focus).setY(0).normalize();
    p.applyAxisAngle(UP,this.arc*t).multiplyScalar(lerp(this.length,this.radius,t));
    p.add(this.focus);
    p.y=lerp(this.saved.y,this.eye.y,t)+this.lift*Math.sin(t*Math.PI);
    return p;
  }

  private reach() {
    const n = Math.max(1,Math.ceil(Math.abs(this.arc)*Math.max(this.length,this.radius)/.8));
    for (let i=1; i<=n; i++) {
      const t=i/n;
      if (this.open(this.orbit(t))) continue;
      if (!this.lift) {
        this.lift=.92;
        if (this.open(this.orbit(t))) continue;
      }
      return (i-1)/n;
    }
    return 1;
  }

  update(hero: PlayerAdventurer, actor: ShoreActor, action: PartnerAction | undefined,
         phase: number, dt: number) {
    this.restore();
    if (!hero.group.visible || !actor.group.visible || !hero.ready || (actor.hd && !actor.hd.root.visible) ||
        (action && action!=='pet' && action!=='feed' && action!=='highFive' && action!=='cheer')) {
      this.reset();
      return;
    }
    const initial=this.actor!==actor;
    const camera=this.camera;
    this.saved.copy(camera.position);
    this.orientation.copy(camera.quaternion);
    hero.group.getWorldPosition(this.player);
    hero.eyePosition(this.eyes);
    const {body}=actor;
    actor.group.getWorldPosition(this.centre);
    const rootY=this.centre.y;
    this.centre.y+=actor.centerY ?? (body.hover && !actor.hd ? 0 : .5*body.height);
    hero.group.getWorldDirection(this.forward).setY(0).normalize();
    this.right.crossVectors(UP,this.forward);
    if (initial) this.begin(hero,actor);

    const gain = 1-Math.exp(-Math.max(0,dt)*15);
    const beat = action ? smoothstep(phase,0,.27)*(1-smoothstep(phase,.7,1)) : 0;
    const mark = action && action!=='cheer' ? getPartnerContact(actor.group) : undefined;
    if (mark?.point) mark.target.localToWorld(this.contact.copy(mark.point));
    else this.contact.lerpVectors(this.eyes,this.centre,.56);
    const height = clamp(this.eyes.y-this.player.y+this.headroom,.46*this.height,this.height*1.04);
    this.crest.copy(this.eyes).y=this.player.y+height;
    this.chest.copy(this.player).y+=Math.max(.90,height*.48);
    this.sight.copy(this.centre);
    this.sight.y=Math.max(this.sight.y,this.player.y+.9,rootY+(body.hover?0:.78));

    const heavy=smoothstep(body.height/this.height,.42,.82);
    const low=!body.hover && body.height<.21*this.height;
    let target=hero.hd ? lerp(.98,.80,heavy) : lerp(.48,.76,heavy);
    if (action==='cheer') target=.52;
    else if (low) target=hero.hd ? .60 : .43;
    this.angle+=clamp((target-this.angle)*gain,-dt*1.08,dt*1.08);
    // Looking from in front of the open shoulder keeps both the hand
    // and the near eye readable as the traveller bends toward the pet.
    this.forward.applyAxisAngle(UP,-this.side*this.angle);
    this.forward.y=.105+.075*heavy;
    this.forward.normalize();
    this.right.crossVectors(UP,this.forward).normalize();
    this.up.crossVectors(this.forward,this.right);
    this.aim.lerpVectors(this.chest,this.centre,.46);
    if (mark?.point) this.aim.lerp(this.contact,.12);
    this.aim.y=this.player.y+Math.max(.43*height,.46*body.height);
    this.lens=Math.tan(camera.fov*Math.PI/360)/camera.zoom;
    this.distance=Math.max(2.6+(.25*(1-beat)),this.saved.distanceTo(this.chest)*.34);
    this.include(this.player,.03*height,.38,.12*height);
    this.include(this.crest,0,.25,.08*height);
    this.include(this.contact,0,.13,.13);
    this.include(this.centre, .51*body.height,.24*body.radius,.14);
    this.include(this.centre,-.46*body.height,.24*body.radius,.11);
    this.include(this.centre,0,Math.max(body.radius*1.3,body.front,body.back),.26*body.height);
    this.desired.copy(this.aim).addScaledVector(this.forward,this.distance+.12+.32*(1-beat));
    this.desired.y=Math.max(this.desired.y,this.player.y+.86);
    if (initial) {
      this.eye.copy(this.desired);
      this.focus.copy(this.aim);
    }
    this.eye.lerp(this.desired,gain);
    this.focus.lerp(this.aim,gain);
    const a=this.right.subVectors(this.saved,this.focus).setY(0);
    const b=this.v.subVectors(this.eye,this.focus).setY(0);
    this.length=a.length();
    this.radius=b.length();
    const horizontal=Math.atan2(a.z*b.x-a.x*b.z,a.dot(b));
    // Preserve the selected direction as a moving hand crosses ±pi.
    this.arc=initial ? horizontal : horizontal + (2*Math.PI)*Math.round((this.arc-horizontal)/(2*Math.PI));
    if (initial) {
      this.limit=this.reach();
      if (this.limit<1) {
        const shortest=this.arc, lift=this.lift;
        const reverse=shortest<0 ? 2*Math.PI : -2*Math.PI;
        this.arc=shortest+reverse;
        this.lift=0;
        if (this.reach()===1) {
          this.limit=1;
        } else {
          this.arc=shortest;
          this.lift=lift;
        }
      }
      this.duration=Math.max(1.48,Math.abs(this.arc)*.55);
    }
    this.clock+=Math.max(0,dt);
    const t=smoothstep(this.clock,0,this.duration)*this.limit;
    const shot=this.orbit(t);
    if(!this.open(shot)) {
      let lo=0,hi=t;
      for(let i=0;i<6;i++) {
        const mid=(lo+hi)*.5;
        if(this.open(this.orbit(mid)))lo=mid;
        else hi=mid;
      }
      this.limit=lo;
      this.orbit(lo);
    }
    this.applied=true;
    camera.position.copy(shot);
    camera.lookAt(this.focus);
    const progress=Math.min(t,this.limit);
    this.rotation.setFromAxisAngle(UP,this.arc*progress).multiply(this.orientation);
    camera.quaternion.slerp(this.rotation,1-smoothstep(this.clock,0,1.1));
    camera.updateMatrixWorld();
  }
}

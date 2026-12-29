import { Group, Vector3, type PerspectiveCamera } from 'three';
import type { PlayerAdventurer } from '../nodes/PlayerAdventurer';
import { PartnerSignal, type PartnerSignalAction } from '../nodes/partnerSignal';
import { ShorePartner, SHORE_TIMING, type ShoreActor, type ShoreFrame, type ShoreSurface } from '../nodes/shorePartner';
import { PartnerCall, CALL_SECONDS, type CallAction } from './partnerCall';
import { PartnerCamera } from './partnerCamera';
import { ShoreEffects } from './shoreEffects';

type Companion = ShoreActor & { playAction(action: 'shake'|'startle', seconds?: number): void };
const isCall = (action: PartnerSignalAction): action is CallAction => action === 'call' || action === 'recall';

/** One shot owns the gesture, its real companion and the camera. Never
 * reparent either actor. Restore the travel pose before each simulation tick. */
export class PartnerScene {
  readonly group = new Group();
  private readonly signal = new PartnerSignal();
  private readonly shore = new ShorePartner();
  private readonly spray = new ShoreEffects();
  private readonly call = new PartnerCall();
  private readonly lens: PartnerCamera;
  private readonly player = new Vector3();
  private readonly target = new Vector3();
  private actor?: Companion;
  private readonly mark = new Vector3();
  private hidden?: Companion;
  private action?: PartnerSignalAction;
  private time = 0;
  private stage = 'idle';
  private frame?: ShoreFrame;
  private sleeping = false;

  constructor(private readonly camera: PerspectiveCamera, private readonly ground: ShoreSurface,
              clear: (eye: Vector3, subject: Vector3, radius: number) => boolean,
              private readonly changed: (sleeping: boolean) => void) {
    this.lens = new PartnerCamera(camera, clear);
    this.group.name = 'partner-scenes';
    this.group.add(this.spray.group, this.call.group);
  }

  get active() { return !!this.action; }
  // Sample before the animation starts. Roaming can choose another side of
  // a tree every frame, but a take-off and its landing must share one mark.
  slotFor(actor: Companion) {
    return this.action && this.actor === actor ? this.mark : undefined;
  }
  get resting() { return this.sleeping; }
  get progress() {
    return {
      action: this.action ?? null, stage: this.stage,
      phase: this.frame?.phase ?? (this.action && isCall(this.action) ? this.time / CALL_SECONDS[this.action] : 0),
      jet: this.frame?.jet ?? 0, splash: this.frame?.splash ?? 0, resting: this.resting,
    };
  }

  private rest(value: boolean) {
    if (this.sleeping === value) return;
    this.sleeping = value;
    this.changed(value);
  }

  private hide(actor: Companion) {
    if (!actor.group.visible) return;
    actor.group.visible = false;
    this.hidden = actor;
  }

  restore() {
    if (this.hidden) {
      this.hidden.group.visible = true;
      this.hidden = undefined;
    }
    if (!this.action) return;
    this.signal.restore();
    this.shore.restore();
    this.lens.restore();
  }

  begin(action: PartnerSignalAction, actor: Companion, hero: PlayerAdventurer, arriving=false): string | undefined {
    if (this.active) return '等伙伴完成动作再发出指令。';
    if (this.sleeping !== (action === 'call') && !(arriving && action==='call')) return '先唤伙伴回来吧。';
    if (this.sleeping && this.actor !== actor) {
      this.cancel();
      return '已换上新的伙伴。';
    }
    this.restore();
    const fail = (message: string) => {
      if (this.sleeping) this.hide(actor);
      return message;
    };
    if (!hero.ready || !actor.group.visible || (actor.hd && (!actor.hd.ready || !actor.hd.root.visible)))
      return fail('伙伴正赶来，再等一会儿。');
    if (isCall(action)) {
      if (!this.call.begin(actor, this.ground)) return fail('等伙伴站稳后再试试。');
    } else if (!this.shore.begin(action,actor,this.ground)) {
      return fail(action==='spray' ? '走到开阔的岸边，面向水面再试试。' : '再靠近水边一点，给伙伴留出起跳的地方。');
    }
    if (!arriving) this.lens.captureEntry();
    this.actor = actor;
    this.mark.copy(actor.group.position);
    this.action = action;
    this.frame = undefined;
    this.stage = action==='call' ? 'windup' : action==='recall' ? 'signal' : 'watch';
    this.time = 0;
    this.rest(false);
    if (action==='call') this.hide(actor);
  }

  private finish(sleeping: boolean) {
    this.restore();
    this.signal.reset();
    this.lens.reset();
    this.shore.cancel();
    this.spray.clear();
    this.call.clear();
    this.time = 0;
    this.frame = undefined;
    this.action = undefined;
    this.stage = sleeping ? 'resting' : 'idle';
    if (sleeping && this.actor) this.hide(this.actor);
    else this.actor = undefined;
    this.rest(sleeping);
  }

  cancel() {
    if (this.actor || this.active || this.resting) this.finish(false);
  }

  update(hero: PlayerAdventurer, actor: Companion, dt: number, reduced: boolean) {
    if (!this.actor) return;
    if (this.actor !== actor || !actor.group.visible || !hero.group.visible || (this.active && !hero.ready)) {
      this.cancel();
      return;
    }
    const action = this.action;
    if (!action) {
      if (this.resting) this.hide(actor);
      return;
    }
    const previous = this.time;
    const t = this.time += Number.isFinite(dt) ? Math.max(0,dt) : 0;
    hero.group.getWorldPosition(this.player);
    if (isCall(action)) {
      const returning = action==='recall';
      const duration = CALL_SECONDS[action];
      if (t>=duration) {
        this.finish(returning);
        return;
      }
      this.stage = returning ? t<.32?'signal':t<1.15?'gather':t<1.85?'return':'settle'
        : t<.46?'windup':t<1.04?'cast':t<1.62?'bloom':'settle';
      this.signal.update(hero,action,t,this.call.center,reduced);
      // The pose continues evaluating while hidden so the moment of arrival
      // never shows a bind pose, shrunken mesh or stale ground contact.
      if (!reduced && !returning && previous < 1.065 && t >= 1.065) actor.playAction('shake',.79);
      if (!reduced) this.lens.update(this.player,actor,undefined,this.call.center,t,duration,dt);
      this.call.update(action,t,actor,this.signal.hand,this.camera,reduced);
      if (returning ? t>=1.10 : t<1.11) this.hide(actor);
    } else {
      const frame = this.frame = this.shore.update(dt,reduced);
      if (!frame || frame.done) {
        this.finish(false);
        return;
      }
      this.stage = frame.stage;
      this.signal.update(hero,action,t,frame.target,reduced);
      this.spray.update(frame,dt,reduced);
      this.target.copy(frame.position);
      this.target.y += actor.centerY ?? ((!actor.body.hover || actor.hd) ? .5 * actor.body.height : 0);
      if (!reduced) this.lens.update(this.player,actor,frame,this.target,t,
        action==='spray' ? SHORE_TIMING.sprayDuration : SHORE_TIMING.plungeDuration,dt);
    }
  }

  dispose() {
    this.sleeping = false;
    this.cancel();
    this.spray.dispose();
    this.call.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }
}

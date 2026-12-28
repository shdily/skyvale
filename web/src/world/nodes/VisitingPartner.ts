import { Group, Vector3 } from 'three';
import { createRoamingModel, type RoamingModel } from '../render/roamingModel';
import { patchPainterlyAir } from '../render/painterly/globalAir';
import type { GroundTravelController } from '../render/GroundTravelController';
import { PARTNER_ACTION_SECONDS, type PartnerAction } from './partnerActions';

/**
 * A captured wild animal has no travel slot. Use its own field rig, including
 * its colour variant and loaded LOD, for care and turn-based encounters.
 * Its transform is relative to the same ground frame as the travelling pair.
 */
export class VisitingPartner {
  readonly group = new Group();
  private actor?: RoamingModel;
  private id?: string;
  private shiny = false;
  private time = 0;
  private age = 0;
  private feet = new Vector3();
  private current?: PartnerAction;
  private ground = (x:number,z:number) => this.surface.sampleVisualGround(x,z);

  constructor(private surface: GroundTravelController, private compact: boolean) {
    this.group.name = 'visiting-partner';
    this.group.visible = false;
  }

  get partnerAction() { return this.current; }
  get partnerPhase() { return this.current ? this.age / PARTNER_ACTION_SECONDS[this.current] : null; }
  get present() { return !!this.actor; }
  get ready() { return !!this.actor && (this.actor.shown?.() ?? true); }
  get lift() {
    const height = this.actor?.crest ?? 1;
    return Math.min(1.43, Math.max(.38, height * .84));
  }

  select(id?: string, shiny = false) {
    if (id === this.id && shiny === this.shiny) return;
    this.dispose();
    if (!id) return;
    const model = createRoamingModel(id, this.compact, this.ground, shiny);
    this.actor = model;
    this.id = id;
    this.shiny = shiny;
    this.time = 0;
    this.group.add(model.mesh);
    this.group.visible = true;
    patchPainterlyAir(this.group, true);
    this.update(0, true);
  }

  play(action: PartnerAction) {
    this.age = 0;
    this.current = action;
  }

  update(dt: number, reduced: boolean) {
    const actor = this.actor;
    if (!actor) return;
    this.time += dt;
    const cue = this.current;
    if (cue) this.age += dt;
    const phase = cue ? Math.min(1,this.age / PARTNER_ACTION_SECONDS[cue]) : 0;
    const beat = Math.sin(Math.PI * phase);
    const energy = reduced ? 0 : beat * beat;
    const reach = cue === 'pet' || cue === 'feed' || cue === 'highFive';
    const approach = reach ? Math.min(1, 2.2 * energy) : 0;
    const step = cue === 'assist' ? .65 * energy : cue === 'guard' ? .34 * energy : 0;
    const jump = cue === 'highFive' ? .34 : cue === 'cheer' ? .2 : cue === 'flight' ? .48 : 0;
    const radius = Math.min(1.6, Math.max(.96, actor.shadow + .53));
    const p = this.group.position;
    p.set(radius + (.50 - radius) * approach, 0, .27 + step - .07 * approach);
    this.feet.copy(p);
    this.group.parent?.localToWorld(this.feet);
    const floor = this.ground(this.feet.x, this.feet.z);
    if (Number.isFinite(floor)) p.y = floor - this.feet.y;
    const hover = actor.aquatic ? .73 + (reduced ? 0 : .065 * Math.sin(this.time * 3.6)) : 0;
    p.y += jump * energy + hover;
    this.group.rotation.set(0, -.26 - (reach ? 1.35 * Math.min(1,beat*1.65) : .26 * beat), 0);
    actor.pose(this.time, cue ? 1 : .32, dt, 2, step * 3, cue === 'guard' && phase < .3 && !reduced);
    if (phase === 1) this.current = undefined;
  }

  dispose() {
    this.actor?.mesh.removeFromParent();
    this.actor?.dispose();
    this.actor = undefined;
    this.id = undefined;
    this.current = undefined;
    this.group.visible = false;
  }
}

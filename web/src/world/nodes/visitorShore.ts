import { MathUtils, Matrix4, SkinnedMesh, type Group, type Object3D } from 'three';
import type { RoamingModel } from '../render/roamingModel';
import type { FieldGesture } from '../render/roamingRig';
import type { PartnerAction } from './partnerActions';
import type { ShoreActor, ShoreFrame, ShoreSurface } from './shorePartner';

const { smoothstep, lerp } = MathUtils;

/** A single active visitor, only while performing a shore action. Build the
 * skinning palette once per frame, then measure the moving silhouette in
 * world space. A plane through the root misses toes crossing a bank crease. */
class ShoreSkin {
  private readonly palette: Matrix4[];
  private readonly basis = new Matrix4();
  low = Infinity;
  high = -Infinity;
  gap = Infinity;

  constructor(private readonly mesh: SkinnedMesh) {
    this.palette = mesh.skeleton.bones.map(()=>new Matrix4());
  }

  measure(surface: ShoreSurface) {
    const mesh=this.mesh, {bones,boneInverses}=mesh.skeleton;
    const {position:p,skinIndex:j,skinWeight:w}=mesh.geometry.attributes;
    this.basis.multiplyMatrices(mesh.matrixWorld,mesh.bindMatrixInverse);
    for (let k=0;k<bones.length;k++) {
      this.palette[k].multiplyMatrices(this.basis,bones[k].matrixWorld).multiply(boneInverses[k]).multiply(mesh.bindMatrix);
    }
    let low=Infinity, high=-Infinity, gap=Infinity;
    for (let i=0;i<p.count;i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      const m=this.palette[j.getX(i)].elements;
      let a=m[0]*x+m[4]*y+m[8]*z+m[12], b=m[1]*x+m[5]*y+m[9]*z+m[13], c=m[2]*x+m[6]*y+m[10]*z+m[14];
      const first=w.getX(i);
      if (first!==1) {
        a*=first; b*=first; c*=first;
        for (let k=1;k<4;k++) {
          const weight=w.getComponent(i,k);
          if (!weight) continue;
          const n=this.palette[j.getComponent(i,k)].elements;
          a+=weight*(n[0]*x+n[4]*y+n[8]*z+n[12]);
          b+=weight*(n[1]*x+n[5]*y+n[9]*z+n[13]);
          c+=weight*(n[2]*x+n[6]*y+n[10]*z+n[14]);
        }
      }
      low=Math.min(low,b);
      high=Math.max(high,b);
      const floor=surface.sampleVisualGround(a,c);
      if (Number.isFinite(floor)) gap=Math.min(gap,b-floor);
    }
    this.low=low;
    this.high=high;
    this.gap=gap;
  }
}

/** The visit owns the mesh. This view borrows it until that exact individual
 * leaves, retaining neither the traveller nor a second copy of the rig. */
export class VisitorSceneActor implements ShoreActor {
  private readonly skins=new WeakMap<SkinnedMesh,ShoreSkin>();
  private readonly cue={action:'pet' as FieldGesture['action'],phase:0,reduced:false,side:1};
  private readonly shore={action:'spray' as ShoreFrame['action'],phase:0,reduced:false};
  private reaction?: 'shake'|'startle';
  private duration=0;
  private elapsed=0;
  private cueActive=false;
  private posed=false;
  private time=0;
  private alert=0;
  private center?: number;
  private low=0;
  private high=0;
  private gap=0;
  private surface?: ShoreSurface;

  constructor(readonly group: Group, private readonly model: RoamingModel, readonly body: ShoreActor['body']) {}

  get hd() { return this.model.hd; }
  get centerY() { return this.center ?? this.model.centerY; }

  playAction(action: 'shake'|'startle', seconds=.79) {
    this.reaction=action;
    this.elapsed=0;
    this.duration=seconds;
  }

  step(time: number, alert: number, dt: number, reduced: boolean, action: PartnerAction | undefined,
       phase: number, side: number): FieldGesture | undefined {
    this.time=time;
    this.alert=alert;
    this.elapsed+=dt;
    if (action || this.elapsed>=this.duration) this.reaction=undefined;
    const active=action ?? this.reaction;
    this.cueActive=!!active;
    if (!active) return;
    this.cue.action=active;
    this.cue.phase=action ? phase : this.elapsed/this.duration;
    this.cue.side=side;
    this.cue.reduced=reduced;
    return this.cue;
  }

  private readonly sample=(mesh: Object3D)=>{
    if (!(mesh instanceof SkinnedMesh) || !this.surface) return;
    let skin=this.skins.get(mesh);
    if (!skin) this.skins.set(mesh,skin=new ShoreSkin(mesh));
    skin.measure(this.surface);
    this.low=Math.min(this.low,skin.low);
    this.high=Math.max(this.high,skin.high);
    this.gap=Math.min(this.gap,skin.gap);
  };

  applyShore(frame: ShoreFrame, surface: ShoreSurface, reduced: boolean) {
    const {group,model}=this;
    if (!this.hd) {
      this.shore.action=frame.action;
      this.shore.phase=frame.phase;
      this.shore.reduced=reduced;
      model.pose(this.time,this.alert,0,2,0,false,this.shore);
      this.posed=true;
      group.updateMatrixWorld(true);
    }
    this.low=this.gap=Infinity;
    this.high=-Infinity;
    this.surface=surface;
    model.mesh.traverseVisible(this.sample);
    this.surface=undefined;
    const scale=group.parent?.matrixWorld.elements[5] ?? 1;
    if (!(scale>.001 && Number.isFinite(this.low+this.high+this.gap))) return;
    const {position:p,time:t,action}=frame;
    this.center=(this.low+this.high)*.5-p.y;
    const hover=this.body.hover, dive=action==='plunge';
    const join=dive ? smoothstep(t,4.9,5.52) : smoothstep(t,4.32,5);
    const contact=hover ? Math.max(0,.055-this.gap) : -this.gap;
    let shift=contact;
    if (dive) {
      // Author the water arc at the bottom of the *posed* skin. Winged rigs
      // carry lift inside a joint, swimmers in the owner, and some in both.
      const low=p.y-this.low;
      if (t<1.84) {
        if (hover) shift=lerp(contact,Math.max(low,.055-this.gap),smoothstep(t,.42,1.84));
      } else {
        const floor=surface.sampleVisualGround(p.x,p.z);
        const level=surface.waterHeight(p.x,p.z);
        const depth=level===undefined ? 0 : Math.max(0,level-floor);
        const wet=t<2.58 ? 1 : smoothstep(depth,0,.19*this.body.height);
        const dry=hover ? Math.max(.055,.12*this.body.height)-this.gap : -this.gap;
        shift=Math.max(-this.gap,lerp(dry,low,wet));
      }
    }
    shift*=smoothstep(t,0,.42)*(1-join);
    group.position.y+=shift/scale;
    p.y+=shift;
    group.updateMatrixWorld(true);
  }

  restoreShore() {
    this.center=undefined;
    if (!this.posed) return;
    this.posed=false;
    if (this.model.mesh.parent===this.group)
      this.model.pose(this.time,this.alert,0,2,0,false,this.cueActive ? this.cue : undefined);
  }
}

import { Euler, MathUtils, Quaternion, type Bone, type Vector3 } from 'three';
import type { PartnerAction } from '../nodes/partnerActions';

export interface FieldGesture {
  action: PartnerAction | 'spray' | 'plunge' | 'shake' | 'startle';
  phase: number;
  reduced: boolean;
  side?: number;
}

export type FieldRole = 'head' | 'chest' | 'eye' | 'ear' | 'wing' | 'wingTip' | 'tail' |
  'tailTip' | 'tailLink' | 'fin' | 'finTip' | 'arm' | 'tip' | 'foot' | 'shell' | 'tongue';

interface Part {
  bone: Bone;
  role: FieldRole;
  sign: number;
  base: Euler;
  support?: { origin:Vector3; parent:Part };
}

const { smoothstep } = MathUtils;
const pulse=(p:number,a:number,b:number,c:number) =>
  smoothstep(p,a,b)*(1-smoothstep(p,b,c));
const delta=new Quaternion(), rest=new Quaternion();

/** Optional additive gestures on top of a field creature's own animation.
 * Idle wildlife has no motion cache. Active companions reuse the same pivots,
 * including interruption, reduced motion and repeated zero-time samples. */
export class FieldMotion {
  private readonly parts:Part[]=[];
  private applied=false;

  constructor(bones:Bone[]) {
    for (const bone of bones) {
      const role=bone.userData.fieldRole as FieldRole | undefined;
      if (!role || role==='eye') continue;
      const part:Part={bone,role,sign:bone.userData.fieldSide || 1,base:new Euler()};
      if (role==='foot' || bone.userData.fieldSupport) {
        const parent=this.parts.find(other=>other.bone===bone.parent);
        if (parent && !parent.bone.userData.fieldSupport) part.support={origin:bone.position.clone(),parent};
      }
      this.parts.push(part);
    }
  }

  restore() {
    if (!this.applied) return;
    for (const part of this.parts) {
      part.bone.rotation.copy(part.base);
      if (part.support) part.bone.position.copy(part.support.origin);
    }
    this.applied=false;
  }

  apply({action,phase:p,reduced,side=1}:FieldGesture) {
    if (!(p>0 && p<1)) return;
    const facing=side<0?-1:1;
    const ease=smoothstep(p,0,.16)*(1-smoothstep(p,.76,1));
    const crest=pulse(p,.06,.38,.73);
    const beat=Math.sin(2*Math.PI*p);
    const drive=reduced ? .48 : 1;
    const ripple=reduced?0:Math.sin(6*Math.PI*p)*ease;
    let nod=0, twist=0, spread=0, sweep=0, flick=0;
    switch(action) {
      case 'spray': {
        const t=5*p;
        const glance=pulse(t,0,.42,1.08);
        const charge=pulse(t,1.08,1.54,1.78);
        const release=pulse(t,1.53,1.79,2.18);
        const jet=smoothstep(t,1.72,1.87)*(1-smoothstep(t,3.55,3.72));
        const recoil=pulse(t,3.55,3.86,4.36);
        nod=-.13*glance+.30*charge-.16*release+.07*jet-.19*recoil;
        twist=-.27*glance+.16*charge-.11*release+.08*recoil;
        spread=.49*charge+.29*release+(.26+.067*ripple)*jet+.27*recoil;
        sweep=-.30*charge+.25*release+.16*ripple*jet+.24*recoil;
        break;
      }
      case 'plunge': {
        const t=5.52*p;
        const launch=pulse(t,1.49,1.77,2.02);
        const leap=pulse(t,1.81,2.21,2.58);
        const impact=pulse(t,2.25,2.58,2.89);
        const turn=pulse(t,2.64,2.96,3.55);
        nod=.20*launch-.23*leap+.28*impact-.16*turn;
        twist=-.20*pulse(t,0,.42,1.04)+.34*turn+.07*ripple;
        spread=.22*launch+.57*leap-.11*impact+.28*turn+.13*ripple;
        sweep=.29*leap-.26*impact+.31*turn+.21*ripple;
        break;
      }
      case 'feed': case 'pet': case 'highFive': {
        // Leave the head and reaching limb to the exact hand contact solver
        // through the middle of the stroke. Anticipate it and settle afterwards.
        const prepare=pulse(p,.025,.12,.21);
        const settle=pulse(p,.78,.88,1);
        nod=(action==='feed'?-.18:action==='highFive'?-.13:.14)*prepare+.11*settle;
        twist=-.11*prepare+.069*settle;
        spread=(action==='highFive' ? .46 : .18)*prepare+.14*settle;
        sweep=.18*prepare-.16*settle;
        flick=.13*pulse(p,.23,.42,.63);
        break;
      }
      case 'guard':
        nod=.16*ease; twist=-.21*crest; spread=.46*ease; sweep=-.21*ease; break;
      case 'flight':
        nod=-.24*crest; twist=.13*ease; spread=.53*ease+.21*ripple; sweep=.28*beat*ease; break;
      case 'assist':
        nod=.19*beat*ease; twist=.27*beat*ease; spread=.31*crest; sweep=-.30*beat*ease; break;
      case 'shake':
        nod=-.08*ease; twist=.34*beat*ease+.18*ripple; spread=.19*ease; sweep=-.26*ripple; break;
      case 'startle':
        nod=-.24*crest; twist=-.18*crest; spread=.56*crest; sweep=.29*crest; break;
      case 'cheer':
        nod=-.26*crest+.075*ripple; twist=.16*beat*ease; spread=.54*ease+.15*ripple; sweep=.29*beat*ease;
    }
    twist*=facing*drive;
    nod*=drive;
    spread*=drive;
    sweep*=drive;
    flick=(flick+.23*spread+.039*ripple)*drive;
    const swim=action==='plunge' ? smoothstep(p,.32,.41)*(1-smoothstep(p,.61,.73)) : 0;
    this.applied=true;
    for (const part of this.parts) {
      const {bone,sign,role,support}=part;
      part.base.copy(bone.rotation);
      if (support) {
        // Compensate the extra trunk rotation at the weight-bearing hip.
        const parent=support.parent.bone;
        const free=role==='foot' ? 0 : swim;
        support.origin.copy(bone.position);
        delta.copy(parent.quaternion).invert().multiply(rest.setFromEuler(support.parent.base));
        bone.position.multiply(parent.scale).applyQuaternion(delta).divide(parent.scale)
          .lerp(support.origin,free);
        if (free===0) {
          bone.quaternion.premultiply(delta);
          continue;
        }
        rest.copy(bone.quaternion).premultiply(delta);
      }
      const grounded=bone.userData.fieldSupport && !support;
      if (grounded && !swim) continue;
      const dip=bone.userData.fieldLow ? .28*nod : nod;
      switch(role) {
        case 'head': {
          const gain=bone.userData.fieldTrunk ? .54 : 1;
          bone.rotateY(twist*gain);
          bone.rotateX(dip*gain);
          break;
        }
        case 'chest':
          bone.rotateY(.48*twist);
          bone.rotateX(.30*dip);
          break;
        case 'wing':
          bone.rotateZ(sign*spread);
          bone.rotateY(sign*.21*sweep);
          break;
        case 'wingTip':
          bone.rotateZ(sign*(.53*spread+.13*sweep));
          bone.rotateY(sign*(.55*sweep-.16*spread));
          break;
        case 'fin': case 'finTip':
          bone.rotateZ(sign*(role==='fin' ? .57 : .35)*spread);
          bone.rotateX(.8*sweep);
          break;
        case 'arm': case 'tip':
          bone.rotateX(-(role==='arm' ? .84 : .46)*spread);
          bone.rotateZ(sign*.50*spread);
          break;
        case 'ear': bone.rotateZ(sign*flick); break;
        case 'tail': case 'tailTip': case 'tailLink':
          bone.rotateY(sweep*(role==='tail' ? .90 : role==='tailTip' ? .60 : .17));
          bone.rotateX(-nod*(role==='tail' ? .40 : .12));
          break;
        case 'tongue': bone.rotateX(.34*nod); break;
        case 'shell': bone.rotateX(-.47*spread); break;
      }
      if (support) bone.quaternion.slerp(rest,1-swim);
      else if (grounded && swim<1) bone.quaternion.slerp(rest.setFromEuler(part.base),1-swim);
    }
  }
}
